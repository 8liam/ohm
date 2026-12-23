import { encodeSpeechPcmRequest } from "@t3tools/shared/speech";
// oxlint-disable effecttsgo/global-fetch-in-effect -- real HTTP streaming boundary test.
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import { expect, vi } from "vite-plus/test";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type AuthEnvironmentScope,
} from "@t3tools/contracts/auth";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import {
  EnvironmentInternalError,
  EnvironmentAuthenticatedAuth,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentVoiceHttpApi,
} from "@t3tools/contracts/environmentHttp";
import {
  SpeechSynthesisError,
  EMPTY_SPEECH_SYNTHESIS_CATALOG,
  SPEECH_SYNTHESIS_MAX_TEXT,
} from "@t3tools/contracts/readAloud";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS } from "@t3tools/contracts/speech";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import type * as NetAddress from "effect/net/NetAddress";
import * as SpeechCleanupTagger from "./cleanup/CleanupTagger.ts";
import * as SpeechModelStore from "./SpeechModelStore.ts";
import * as SpeechService from "./SpeechService.ts";
import * as LocalSpeechSynthesis from "./LocalSpeechSynthesis.ts";
import * as SpeechSynthesisStreams from "./synthesisStreams.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { speechHttpApiLayer } from "./http.ts";
import * as MathSpeech from "./MathSpeech.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";

const decodeSessionId = Schema.decodeUnknownSync(AuthSessionId);
const decodeInternalError = Schema.decodeUnknownEffect(EnvironmentInternalError);

const principalWith = (scopes: ReadonlySet<AuthEnvironmentScope>) =>
  Layer.succeed(EnvironmentAuthenticatedAuth, (effect) =>
    effect.pipe(
      Effect.provideService(EnvironmentAuthenticatedPrincipal, {
        sessionId: decodeSessionId("voice-test"),
        subject: "test",
        method: "bearer-access-token",
        scopes,
      }),
    ),
  );
const principal = (...scopes: AuthEnvironmentScope[]) => principalWith(new Set(scopes));

const dependencies = Layer.mergeAll(
  Layer.mock(SpeechSynthesisStreams.SpeechSynthesisStreams)({}),
  Layer.mock(ProviderRegistry.ProviderRegistry)({ getProviders: Effect.succeed([]) }),
  Layer.mock(ServerSettings.ServerSettingsService)({
    getSettings: Effect.succeed(DEFAULT_SERVER_SETTINGS),
  }),
  Layer.succeed(
    TextGeneration.TextGeneration,
    TextGeneration.TextGeneration.of({
      generateCommitMessage: () => Effect.die("not used"),
      generatePrContent: () => Effect.die("not used"),
      generateBranchName: () => Effect.die("not used"),
      generateThreadTitle: () => Effect.die("not used"),
      generateReviewGuide: () => Effect.die("not used"),
      generateTranscriptionPostProcessing: () => Effect.die("not used"),
    }),
  ),
);

effectIt.effect.each([false, true])(
  "guards speech generation and model discovery with operate scope (%s)",
  (allowed) =>
    Effect.gen(function* () {
      const start = vi.fn<SpeechSynthesisStreams.SpeechSynthesisStreams["Service"]["start"]>(() =>
        Effect.succeed("stream-token"),
      );
      const local = {
        download: vi.fn(() => Effect.succeed(EMPTY_SPEECH_SYNTHESIS_CATALOG)),
        wordTiming: Effect.succeed({ state: "downloadable" as const, size: 205 }),
      };
      const { handler, dispose } = HttpRouter.toWebHandler(
        HttpApiBuilder.layer(HttpApi.make("environment").add(EnvironmentVoiceHttpApi)).pipe(
          Layer.provide(speechHttpApiLayer),
          Layer.provide(Layer.mock(MathSpeech.MathSpeech)({})),
          Layer.provide(Layer.mock(ServerEnvironment.ServerEnvironment)({})),
          Layer.provide(Layer.mock(LocalSpeechSynthesis.LocalSpeechSynthesis)(local)),
          Layer.provide(
            principal(allowed ? AuthOrchestrationOperateScope : AuthSettingsWriteScope),
          ),
          Layer.provide(Layer.mock(SpeechSynthesisStreams.SpeechSynthesisStreams)({ start })),
          Layer.provide(Layer.mock(SpeechService.SpeechService)({})),
          Layer.provide(dependencies),
          Layer.provide(HttpServer.layerServices),
          Layer.provide(NodeServices.layer),
        ),
        { disableLogger: true },
      );
      yield* Effect.addFinalizer(() => Effect.promise(dispose));
      const context = yield* Layer.build(NodeServices.layer);
      const payload = {
        text: "Hello.",
        model: "speech",
        voice: "reader",
        speed: 1,
        language: "auto",
      };
      const call = (text: string, provider = "xai") =>
        Effect.promise(() =>
          handler(
            new Request(`http://localhost/api/voice/synthesis/${provider}/stream`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ ...payload, text }),
            }),
            context,
          ),
        );
      const response = yield* call(payload.text);
      const catalog = yield* Effect.promise(() =>
        handler(new Request("http://localhost/api/voice/synthesis/xai/models"), context),
      );
      expect(response.status).toBe(allowed ? 200 : 403);
      // Enclave has no cloud voices, so a cloud catalog is refused once the scope check passes.
      expect(catalog.status).toBe(allowed ? 422 : 403);
      // Installing a local model downloads hundreds of megabytes, so it needs settings access.
      const install = yield* Effect.promise(() =>
        handler(
          new Request("http://localhost/api/voice/synthesis/local/models/download", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ modelId: "supertonic-3" }),
          }),
          context,
        ),
      );
      expect(install.status).toBe(allowed ? 403 : 200);
      expect(local.download).toHaveBeenCalledTimes(allowed ? 0 : 1);
      expect((yield* call(payload.text, "local")).status).toBe(allowed ? 200 : 403);
      expect(start).toHaveBeenCalledTimes(allowed ? 2 : 0);
      if (allowed) {
        expect(yield* Effect.promise(() => response.json())).toEqual({ token: "stream-token" });
        expect(start).toHaveBeenCalledWith("xai", payload);
        expect(start).toHaveBeenCalledWith("local", payload);
        expect((yield* call("a".repeat(SPEECH_SYNTHESIS_MAX_TEXT + 1))).status).toBe(400);
        expect(start).toHaveBeenCalledTimes(2);
        start.mockReturnValueOnce(
          Effect.fail(
            new SpeechSynthesisError({
              provider: "xai",
              reason: "unavailable",
              cause: new Error("private provider diagnostic"),
            }),
          ),
        );
        const failure = yield* call(payload.text);
        expect(failure.status).toBe(422);
        const body = yield* Effect.promise(() => failure.json());
        expect(body).toMatchObject({ provider: "xai", reason: "unavailable" });
        expect(body).not.toHaveProperty("cause");
        expect(JSON.stringify(body)).not.toContain("private provider diagnostic");
      }
    }).pipe(Effect.scoped),
);

effectIt.live("transcribes chunked audio longer than five minutes", () =>
  Effect.gen(function* () {
    const transcribe = vi.fn(() => Effect.succeed("transcript"));
    const routes = HttpApiBuilder.layer(
      HttpApi.make("environment").add(EnvironmentVoiceHttpApi),
    ).pipe(
      Layer.provide(speechHttpApiLayer),
      Layer.provide(Layer.mock(MathSpeech.MathSpeech)({})),
      Layer.provide(Layer.mock(ServerEnvironment.ServerEnvironment)({})),
      Layer.provide(Layer.mock(LocalSpeechSynthesis.LocalSpeechSynthesis)({})),
      Layer.provide(principal(AuthOrchestrationOperateScope)),
      Layer.provide(
        Layer.succeed(SpeechService.SpeechService, {
          status: Effect.succeed({ supported: false as const, reason: "test" }),
          prepareModel: Effect.void,
          unloadModel: () => Effect.die("Settings write scope is required"),
          models: () => Effect.succeed({ models: [] }),
          downloadModel: () => Effect.succeed({ models: [], cancelled: false }),
          linkModels: () => Effect.succeed({ models: [] }),
          selectModel: () => Effect.succeed({ models: [] }),
          cancelDownload: () => Effect.succeed({ models: [] }),
          updateAcceleration: () => Effect.succeed({ supported: false as const, reason: "test" }),
          updateModelUnloadTimeout: () =>
            Effect.succeed({ supported: false as const, reason: "test" }),
          transcribe,
          startStream: () => Effect.die("not used"),
          removeModel: () => Effect.succeed({ models: [] }),
        }),
      ),
    );
    yield* Effect.gen(function* () {
      yield* Layer.build(HttpRouter.serve(routes, { disableLogger: true, disableListenLog: true }));
      const server = yield* HttpServer.HttpServer;
      const address = server.address as NetAddress.InetAddress;
      const host = address._tag === "InetAddressV6" ? "[::1]" : "127.0.0.1";
      const url = `http://${host}:${address.port}/api/voice/transcribe`;
      const select = yield* Effect.promise(() =>
        fetch(new URL("models/select", url), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ modelId: "test" }),
        }),
      );
      expect(select.status).toBe(403);
      const unload = yield* Effect.promise(() =>
        fetch(new URL("models/unload", url), { method: "POST" }),
      );
      expect(unload.status).toBe(403);
      const changeKey = yield* Effect.promise(() =>
        fetch(new URL("cloud/xai/key", url), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key: "fixture" }),
        }),
      );
      expect(changeKey.status).toBe(403);
      const pcm = new Uint8Array(new Float32Array(16_000 * 6 * 60).buffer);
      const body = encodeSpeechPcmRequest(pcm, DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS);
      const response = yield* Effect.promise(() =>
        fetch(url, {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: new ReadableStream({
            start(controller) {
              controller.enqueue(body.subarray(0, body.length / 2));
              controller.enqueue(body.subarray(body.length / 2));
              controller.close();
            },
          }),
          duplex: "half",
        }),
      );
      expect(response.status).toBe(200);
      expect(transcribe).toHaveBeenCalledWith(pcm, DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS, "float32");
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeHttpServer.layerTest, dependencies)));
  }),
);

effectIt.effect.each([
  {
    error: new SpeechService.SpeechInvalidAudioError({ byteLength: 3, message: "invalid PCM" }),
    reason: "invalid_audio",
  },
  {
    error: new SpeechService.SpeechBusyError({ operation: "transcription" }),
    reason: "speech_busy",
  },
  {
    error: new SpeechService.SpeechModelUnmatchedError({ source: "/models/other.gguf" }),
    reason: "speech_model_unmatched",
  },
])(
  "returns a typed client error for $reason instead of HTTP 500",
  ({ error, reason, ...options }) =>
    Effect.gen(function* () {
      // Only authentication and the native service are replaced; exercise the actual HTTP handlers and codecs.
      const transcribe = vi.fn(() => Effect.fail(error));
      const service = Layer.succeed(SpeechService.SpeechService, {
        status: Effect.succeed({ supported: false as const, reason: "test" }),
        prepareModel: Effect.void,
        unloadModel: () => Effect.fail(error),
        models: () => Effect.succeed({ models: [] }),
        downloadModel: () => Effect.fail(error),
        linkModels: () => Effect.fail(error),
        selectModel: () => Effect.fail(error),
        cancelDownload: () => Effect.fail(error),
        updateAcceleration: () => Effect.fail(error),
        updateModelUnloadTimeout: () => Effect.fail(error),
        transcribe,
        startStream: () => Effect.fail(error),
        removeModel: () => Effect.fail(error),
      });
      const api = HttpApi.make("environment").add(EnvironmentVoiceHttpApi);
      const { handler, dispose } = HttpRouter.toWebHandler(
        HttpApiBuilder.layer(api).pipe(
          Layer.provide(speechHttpApiLayer),
          Layer.provide(Layer.mock(MathSpeech.MathSpeech)({})),
          Layer.provide(Layer.mock(ServerEnvironment.ServerEnvironment)({})),
          Layer.provide(Layer.mock(LocalSpeechSynthesis.LocalSpeechSynthesis)({})),
          Layer.provide(principal(AuthOrchestrationOperateScope)),
          Layer.provide(service),
          Layer.provide(HttpServer.layerServices),
          Layer.provide(dependencies),
          Layer.provide(NodeServices.layer),
        ),
        { disableLogger: true },
      );
      yield* Effect.addFinalizer(() => Effect.promise(dispose));
      const request = new Request("http://localhost/api/voice/transcribe", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body:
          "malformedOptions" in options
            ? new Uint8Array([255, 255, 255, 255])
            : encodeSpeechPcmRequest(new Uint8Array(3), DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS),
      });
      const context = yield* Layer.build(Layer.mergeAll(dependencies, NodeServices.layer));
      const response = yield* Effect.promise(() => handler(request, context));
      if ("malformedOptions" in options) {
        expect(transcribe).not.toHaveBeenCalled();
      } else {
        expect(transcribe).toHaveBeenCalledWith(
          new Uint8Array(3),
          DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS,
          "float32",
        );
      }
      expect(response.status).toBe(400);
      expect(yield* Effect.promise(() => response.json())).toMatchObject({
        code: "invalid_request",
        reason,
      });
    }),
);

effectIt.effect(
  "surfaces safe download failure detail on /api/voice/models/download and omits raw defects",
  () =>
    Effect.gen(function* () {
      const tlsCause = new HttpClientError.HttpClientError({
        reason: new HttpClientError.TransportError({
          request: HttpClientRequest.get("https://huggingface.co/secret-org/model?token=secret"),
          cause: new TypeError("fetch failed", {
            cause: Object.assign(new Error("self signed certificate in certificate chain"), {
              code: "SELF_SIGNED_CERT_IN_CHAIN",
            }),
          }),
        }),
      });
      let nextFailure: "tls" | "defect" = "tls";
      const speechLayer = SpeechService.layer.pipe(
        Layer.provide(
          Layer.succeed(
            SpeechModelStore.SpeechModelStore,
            SpeechModelStore.SpeechModelStore.of({
              isReady: () => Effect.succeed(false),
              installedPath: () => Effect.undefined,
              download: () =>
                nextFailure === "tls"
                  ? Effect.fail(tlsCause)
                  : Effect.fail(
                      PlatformError.systemError({
                        _tag: "Unknown",
                        module: "FileSystem",
                        method: "writeFile",
                        cause: new Error("raw /secret/path defect"),
                      }),
                    ),
              link: () => Effect.succeed([]),
              linkedFrom: () => Effect.undefined,
              remove: () => Effect.void,
            }),
          ),
        ),
        Layer.provide(
          Layer.succeed(
            SpeechCleanupTagger.SpeechCleanupTagger,
            SpeechCleanupTagger.SpeechCleanupTagger.of({
              clean: () => Effect.undefined,
              release: Effect.void,
            }),
          ),
        ),
        Layer.provide(dependencies),
        Layer.provide(NodeServices.layer),
        Layer.orDie,
      );
      const { handler, dispose } = HttpRouter.toWebHandler(
        HttpApiBuilder.layer(HttpApi.make("environment").add(EnvironmentVoiceHttpApi)).pipe(
          Layer.provide(speechHttpApiLayer),
          Layer.provide(Layer.mock(MathSpeech.MathSpeech)({})),
          Layer.provide(Layer.mock(ServerEnvironment.ServerEnvironment)({})),
          Layer.provide(Layer.mock(LocalSpeechSynthesis.LocalSpeechSynthesis)({})),
          Layer.provide(principal(AuthSettingsWriteScope)),
          Layer.provide(speechLayer),
          Layer.provide(HttpServer.layerServices),
          Layer.provide(dependencies),
          Layer.provide(NodeServices.layer),
        ),
        { disableLogger: true },
      );
      yield* Effect.addFinalizer(() => Effect.promise(dispose));
      const context = yield* Layer.build(Layer.mergeAll(dependencies, NodeServices.layer));
      const post = () =>
        Effect.promise(() =>
          handler(
            new Request("http://localhost/api/voice/models/download", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ modelId: "handy-computer/parakeet-unified-en-0.6b-gguf" }),
            }),
            context,
          ),
        );

      const tlsResponse = yield* post();
      expect(tlsResponse.status).toBe(500);
      const tlsDecoded = yield* decodeInternalError(
        yield* Effect.promise(() => tlsResponse.json()),
      );
      expect(tlsDecoded.detail).toContain("SELF_SIGNED_CERT_IN_CHAIN");
      expect(tlsDecoded.detail).toContain("NODE_USE_SYSTEM_CA=1");
      expect(tlsDecoded.detail).toContain("NODE_EXTRA_CA_CERTS");
      expect(tlsDecoded.detail).not.toContain("token=secret");
      expect(tlsDecoded.message).toBe(tlsDecoded.detail);

      nextFailure = "defect";
      const rawResponse = yield* post();
      expect(rawResponse.status).toBe(500);
      const rawDecoded = yield* decodeInternalError(
        yield* Effect.promise(() => rawResponse.json()),
      );
      expect(rawDecoded.detail).toBeUndefined();
      expect(rawDecoded.message).toBe(
        "The environment failed to answer this request (internal_error).",
      );
    }),
);
