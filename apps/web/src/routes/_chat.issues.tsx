import { createFileRoute, redirect } from "@tanstack/react-router";

import { ISSUES_ENABLED } from "../components/issue/issue.config";
import { IssuesPage } from "../components/issue/IssuesPage";
import { issuesSearchFromUrl } from "../components/issue/issuesSearch.logic";

export const Route = createFileRoute("/_chat/issues")({
  validateSearch: issuesSearchFromUrl,
  beforeLoad: () => {
    if (!ISSUES_ENABLED) throw redirect({ to: "/", replace: true });
  },
  component: IssuesPage,
});
