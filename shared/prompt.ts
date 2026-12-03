export type CraftKind = "website" | "app" | "game";

/**
 * The first message of an agent started from the panel. The connected agent is the builder: it
 * studies with the craft_anything tools, builds in the workspace with its own tools and
 * permissions, and checks its result against the original. The person's request is quoted as
 * data, so text inside it cannot rewrite these rules.
 */
export function buildCraftPrompt(input: {
  kind: CraftKind;
  target: string;
  request: string;
  mode: "clean-room" | "deep";
}): string {
  const target = input.target.trim() || "(none: build from the request alone)";
  const rules =
    input.mode === "deep"
      ? "Deep mode: the tools may read the original's code, files and page source, for the person's private use."
      : "Clean room: never read the original's code, files or page source. Work only from what a visitor sees (screenshots, visible text, measured layout, colours, fonts, spacing) and any pictures the person adds. If a tool refuses, say so; do not work around it.";
  return [
    "Use the craft_anything tools to study the target, then build the person's own version in this workspace.",
    "",
    `Kind: ${input.kind}`,
    `Target: ${target}`,
    `Request: ${JSON.stringify(input.request.trim())}`,
    "",
    rules,
    "",
    "Steps:",
    "1. Study: call core_investigation_show, then open the target with core_target_open (absolute path or address). Ask for summaries first and page for detail. Enable further toolsets only when needed.",
    "2. Build: write the new project in this workspace, in the stack the request names or a sensible default.",
    "3. Check: compare your build with the original using the tools, list what does not match yet and fix the important gaps.",
    "4. Ready: tell the person how to open or run the result and what still differs.",
    "",
    "Ask the person in this conversation when a decision is theirs. Do not copy logos, photos or text unless the person confirms they own them or have permission. Only study software the person owns or may examine; never bypass DRM, logins or anti-cheat.",
  ].join("\n");
}
