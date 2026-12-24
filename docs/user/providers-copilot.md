# GitHub Copilot

Ohm runs the [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli) on your machine with your Copilot plan, through GitHub's Copilot SDK. GitHub Copilot is on by default.

## Set up GitHub Copilot

1. Install the CLI on the server machine from the [Welcome page](./welcome-page.md), or yourself with `npm install -g @github/copilot`.
2. Run `copilot`, then `/login`, as the user running Ohm. If you already use the GitHub CLI (`gh`), Copilot can use that login instead.
3. Open **Settings → Providers** and refresh provider status. Set **Binary path** if `copilot` is not on `PATH`.

For GitHub Enterprise Server or a data-residency host, add `GH_HOST` with that host in the instance's **Environment** settings. Copilot reads it itself.

To use another account for one instance, add `COPILOT_GITHUB_TOKEN` in that instance's **Environment** settings. It overrides the saved login. Ohm ignores GitHub tokens inherited from the server process. The [GitHub account you choose for a repository](./source-control.md) never changes the account Copilot runs on. An instance with its own `COPILOT_GITHUB_TOKEN` also gives the repository's account to `gh`; other instances leave `gh` on its own login.

Ohm turns off the Copilot runtime's session telemetry for every session it starts.

## Models and context window

- **Models**: Listed from your Copilot account. **Auto** lets Copilot choose, and offers a **Tier** when your plan has more than one. Models your organization has turned off are hidden.
- **Context window**: Models with a larger window start on the standard one. The larger window costs more, so Ohm uses it only when you pick it.
- **Custom agents**: Your own Copilot agents and those in the project's `.github/agents` appear under **Agent** in the model picker. The thread keeps the model you picked, even if the agent names another one.
- **Usage** shows your allowances under **Limits**, and **Tokens** from the turns Copilot ran in Ohm. Cost estimates use API prices and can differ from the credits or premium requests charged to your plan.

## Permission modes

- **Supervised**: Asks before edits and commands. Copilot reads files in the workspace, and runs commands it considers read-only, without asking.
- **Auto-accept edits**: Accepts edits inside the thread's folders and asks for the rest.
- **Auto**: Copilot reviews its own actions and asks about the ones it is unsure of.
- **Full access**: Runs without approval prompts, except for the few actions Copilot still asks about.

### Your Copilot settings

Ohm follows the Copilot CLI's own `settings.json` on the server machine: its sandbox, allowed and blocked URLs, disabled skills, extra skill folders, memory, image generation, and co-author line. Changes apply on the first message you send after the current turn and any background commands and agents finish. Use **Stop** to end that work sooner.

- **Sandbox**: When Copilot needs to run a command outside its sandbox, it asks first, even in **Full access**.
- **A project's own commands**: Hooks in `.github/hooks`, language servers in `.github/lsp.json`, and MCP servers in the project's agent files run in **Full access**, or in any mode if you have trusted the repository's root folder in the Copilot CLI. Otherwise the project's agents still work, without those servers.

### Company policies

If your company manages Copilot, its [managed settings](https://docs.github.com/en/copilot/how-tos/administer-copilot/manage-for-enterprise/use-managed-settings/deploy-managed-settings) apply in every permission mode, as they do in the Copilot CLI. Commands your company blocks do not run. When it sets command rules or turns off automatic approval, **Full access** can still ask before running commands.

## Work with threads

- **Steering**: A follow-up joins the running turn. If a command is running, Copilot moves it to the background and keeps it going.
- **Background agents**: When an agent Copilot left running finishes, its result arrives as a new turn. **Stop** also ends those agents.
- **Fork, rewind, and `/compact`** are supported.
- **Stop and resume**: **Resume** continues a stopped turn where it left off. Interrupting with a new message leaves background commands and agents running.
- **Skills and commands**: Copilot's own skills appear in the composer's `$` menu. `/review`, `/security-review`, `/research`, `/rubber-duck`, and `/init` work as they do in the Copilot CLI.
- **MCP servers**: Copilot loads the servers from its own config. If one needs you to sign in, Ohm shows a sign-in link.
- **Images**: Images Copilot generates appear in its reply.
- **Text generation**: Copilot writes thread titles, commit messages, and PR descriptions when Amp is not available. Each one counts against your Copilot plan.

## Coming from an earlier Ohm version

Earlier versions ran Copilot over ACP. Your Copilot instances keep their IDs and threads. **Copilot executable** becomes **Binary path**, and a **GitHub Enterprise host** becomes the instance's `GH_HOST` variable. The first message in an older Copilot thread starts a new Copilot session and hands it the conversation so far.

A [managed policy](./managed-policy.md) that names the `copilot` driver still applies to Copilot.
