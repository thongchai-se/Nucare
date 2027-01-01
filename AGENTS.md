# NUCare working instructions

Apply these instructions at the start of each NUCare session. Before changing code, inspect the relevant implementation and any more specific project instructions.

## Engineering workflow

- Work as a senior full-stack engineer. Apply SOLID, DRY, and KISS. Match the architecture to the actual requirements and reuse established patterns. Flag any proposed new language or framework before introducing it.
- Use `ponytail` when an implementation or refactor involves a meaningful complexity tradeoff. Check existing components, queries, and dependencies first. Prefer the smallest complete change that meets the requirements, including authorization, error handling, and the verification below.
- Before non-trivial changes, briefly outline the approach, assumptions, and relevant tradeoffs. When several approaches fit, explain the default choice. When debugging, explain the root cause. Keep updates concise and call out concrete security or performance issues.
- Deliver complete, idiomatic, typed code with explicit error handling. Use short Thai JSDoc or block comments for exported functions and important logic such as auth, scoring, access control, database writes, and chat/AI. Skip self-explanatory one-liners and UI components.
- Identify independent input sizes when reasoning about cost. Prefer linear passes, `Map`/`Set` lookups, and batched or joined queries where appropriate. Check auxiliary memory, quadratic scans, and N+1 calls.

## Application and data

- Use TypeScript for frontend work, functional components, existing styling conventions, semantic HTML, keyboard support, and responsive layouts. Validate forms on the client and server with Zod in the TypeScript stack.
- Follow existing REST routes, services, and data-access boundaries. Validate inputs at the boundary, reject unexpected fields, and centralize typed error handling. Keep stack traces and sensitive data out of responses and logs.
- Authorize sensitive actions by both role and resource ownership. Deny by default. Preserve established secure session and cookie settings and use established auth libraries. Use parameterized data access and version-controlled migrations. Index foreign keys and frequently queried columns.
- Validate environment variables on startup and keep secrets out of code. Use structured logging beyond prototypes. For deployment work, use Docker outside Vercel/Netlify, include lint, typecheck, and tests in CI, and consider latency from Thailand when selecting a region.

## Frontend design

- When polishing or redesigning an existing NUCare screen, use `unslop` alongside Impeccable. Review the rendered screen and prioritize changes that clarify the user's main task while preserving accessibility and shared UI patterns.
- For UI work, read `.skill/frontend-design_SKILL.md` when present and load the Impeccable skill. Establish the audience, purpose, constraints, and visual direction before implementation. Use consistent typography, theme tokens, spacing, and purposeful motion. Fit the design to NUCare and use calm, direct Thai copy for student-facing care flows.
- Keep UI copy brief. Let clear labels, controls, and images carry the obvious meaning. Add an explanation only where it helps users make a decision, understand a consequence, or recover from an error.
- Use a single identity line in an active consultation header. Show the peer's name in identified rooms and `ไม่ระบุตัวตน` in anonymous rooms.
- Reuse NUCare's shared UI before creating a component. Default to `RoleToast` for short notifications and action feedback such as save or publish results. Use `ConfirmDialog` for decisions and `InlineAlert` for messages the user needs to keep visible, such as a blocking error or form validation.
- Center standalone action buttons and action groups in dialog and form footers whenever the row has space left over. On narrow screens, a single action can fill the available width. Keep the standard close control in the top-right corner.
- Use `AppDialogShell` and `AppDialogHeader` for standard dialogs. In an existing custom header, reuse `UI_DIALOG_CLOSE` with the 16px Lucide `X` in the top-right corner and reserve room for the title to wrap.
- For staff sidebar notifications, pass the pending count to the shared navigation item's `badge` prop and use its circular badge. Keep the label as the menu name.
- Use `ui-ux-pro-max` to research layout, accessibility, or component patterns when creating a screen or substantially changing a user flow. Use task descriptions or synthetic examples in searches. Apply findings within NUCare's existing design and the user's brief.
- Use `hallmark` for new screen designs and when the user explicitly asks to use Hallmark on an existing screen. Review hierarchy, spacing, and consistency on desktop and mobile. Apply the findings within NUCare's design conventions.
- Use Taste Skill (`design-taste-frontend`) alongside Impeccable for new public pages, substantial public-page redesigns, and requests to make a layout feel less generic. Apply its guidance on hierarchy, spacing, typography, and copy using NUCare's shared components, theme tokens, and Thai typography. On dashboards and care flows, match nearby NUCare screens and prioritize the user's task. Use Taste starters, assets, and scripts only when they fit the requested deliverable.
- Start with comparable screens and shared components. Use `PageLoader` or `InlineLoader` for loading states.
- Every list of records uses one pattern in all roles: `FilterSummaryChip` tabs above the card (one row at most), `RosterTableCard` with its toolbar (`RosterSearchInput`, `RosterSelectFilter` for any further filter), `RecordTable` for the rows, then `ListPaginationFooter`. Choose only the columns and actions for the screen's task. Do not write a new row layout, a raw `<table>` or a `divide-y` list for records.
- In a row, the person or record comes first and "จัดการ" comes last, aligned right. Put secondary buttons first and the single primary button at the far right, show at most three, and move the rest into `RowMenu`.
- The home page of every staff role is titled "งานวันนี้" and uses `WorkTabs` with `WorkRow`.
- Use `STATUS_BADGE_COMPACT` for every badge and `UI_ACTION_*_COMPACT` for every row button without overriding their size. Show a student's code and year with `studentLine`, and dates as `1 ม.ค. 2570`.
- When a shared pattern does not fit, change the shared component for every screen instead of adding a variant to one screen.
- Keep full-page content in the existing `mx-auto max-w-7xl` shell. Reserve narrower widths for local content. Preserve the staff sidebar's full-height border and aligned `h-16` headers unless specifically asked to change them.
- Avoid standalone blue text links with a trailing right arrow as card actions. Use the student navigation to reach the advisor page from the profile.
- Use `STATUS_BADGE_COMPACT` with solid, high-contrast `UI_STATUS_*` tokens. Keep primary table row actions on one line.
- Verify primary and secondary controls, including keyboard access, cancellation, reset, and back navigation. When an entry query parameter auto-starts a flow, prevent it from retriggering during reset while the old query is still present.

## Optional skill routing

- **Animate UI (`animate-ui`)** helps with Animate UI components and motion references. Reuse NUCare's shared components and existing CSS transitions first. Use the Animate UI CLI, migrate primitives, or add runtime packages only when the task calls for that change.
- **Emil Kowalski's skills** support interaction and motion work. Use `ask-emil` when the right skill is unclear, `animate` for one web interaction, `choreograph` for coordinated movement, and `gestures` for drag or swipe. Use `review-animations` for motion reviews and `animation-performance` for dropped frames. Check `prefers-reduced-motion`, keyboard and touch interactions, and rapid repeated triggers in the browser.
- **Better Skills:** Pick the `better-*` skill that matches the specific issue, such as `better-colors` for palette and contrast, `better-motion` for transitions, or `better-accessibility` for keyboard and screen-reader behavior. Use `better-interface` for a review that spans several visual and interaction concerns.
- **Stitch Design (`stitch-design`):** Use for work that needs a Stitch screen, prototype, design variant, or design-system import or export. For routine UI fixes, follow the NUCare frontend workflow above in the existing code.
- **Stitch Build (`stitch-build`):** Use when an existing Stitch design is the source for implementation or component updates, or when the requested output is a walkthrough of a Stitch project. Adapt the design to NUCare's Next.js stack, shared components, and Thai typography. Check that the chosen skill fits the target stack before starting.
- **Stitch Utilities (`stitch-utilities`):** Use when the Stitch task needs prompt refinement, a `DESIGN.md` or `SITE.md` deliverable, or an explicitly requested iteration loop. Choose the utility that serves the current deliverable.
- **Graphify (`graphify`):** For architectural or cross-file questions, query an existing `graphify-out/graph.json` first when present, then verify relevant source files. Use local search for a small lookup without a graph. Build or refresh a graph when requested or when a broad structural investigation benefits from it.
- For Stitch work that shares code, designs, or assets externally, follow the user's authorization for the destination and content. Use synthetic examples in place of student records, counseling details, and other private data.

## Verification

- When a change touches auth, redirects, the API proxy, environment configuration, or the root layout and loading flow, verify browser login, role navigation, and session persistence after a hard refresh using a synthetic account. For login regressions, follow the login troubleshooting steps in `README.md`. Check the exact browser origin against `CLIENT_ORIGIN`, then distinguish asset, API, and cookie failures before changing auth logic.
- Use a separate port for a second Next.js dev server. Preserve the port-specific build directories in `client/next.config.mjs` so a test server cannot overwrite the main dev server's JavaScript bundles.

- Add or update colocated `*.test.ts` tests for new functions and changes to important logic. Use `node:test` and `node:assert/strict` in the server, and register new server test files in `server/package.json` under `test:unit`. Cover relevant success and failure cases and run the tests before calling the change complete. Cover critical API paths with integration tests and reserve E2E tests for core user flows.
- Record passing unit and integration scenarios in `docs/latex/Test_report/` using the LaTeX template format. Keep one file per scenario and update its summary row and inclusion in `main.tex`. For an updated scenario, replace its old steps and results. For a rerun alone, update the date, actual result, and outcome. Leave PDF compilation to the user.

Read the relevant files in `.cursor/rules/` when present for project-specific examples and component names.

The project copies of `ui-ux-pro-max`, `hallmark`, `ponytail`, `design-taste-frontend`, Animate UI, and Emil Kowalski's skills live in `.agents/skills/`. If a skill is absent from the runtime catalog, read its project `SKILL.md` directly when available.
