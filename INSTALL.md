# Claudex

Claude, Codex and Gemini, working together from Claude Code. Claudex brings Codex
(OpenAI's coding agent, on your own ChatGPT plan) and Gemini (Google's, through the Antigravity
app on your own Google plan) into Claude Code, one or both at once:

- reviews and second opinions, and joint reviews where Claude and Codex compare notes
- Gemini anywhere Codex works, or both side by side on one stage: two reviews to weigh on one card, a three-way joint review, a task each builds in its own worktree (Claude keeps the better), and a council of three on one board; pick who, and each one's model and effort, in the pane's New panel
- councils: Claude and Codex each score the work out of 10, to one decimal, sealed until both are in, round after round until both reach your bar (Claude fixes what is in scope between rounds); on a page, both judge fresh desktop and phone screenshots every round, plus any Claude takes itself
- tasks Codex builds in its own copy of the repo, which Claude checks and applies (whole or file by file), with one-click undo
- build loops where they review each other's work, and bigger jobs Claude splits between them, on one board
- a two-way line while Codex works: you or Claude send it notes; Codex tells Claude what it finds, and asks when it needs an answer, either waiting for it or carrying on while Claude thinks; Claude can ask Codex how it is going without interrupting it (Codex 0.169 or later)
- notes for Codex's next round, queued while it works, that start the next round by themselves when it finishes
- Codex can use its own browser (the Codex app's Browser use): when it wants a site, you get Allow once / Always allow / Deny
- open findings fixed in one go (the task starts from its review's own Codex conversation), another try at a task beside the first, and pictures

It has live cards in the chat, a band above the prompt where Claude and Codex
work on a little stage (what Codex does lands on the floor between them, step
by step), and the Claudex pane (`/claudex`). It works on macOS and Windows.

## What you need

- **Claude Code**, the desktop app or the terminal.
- **Codex, signed in with your ChatGPT account.** The Codex desktop app is best (Claudex uses its CLI); on a Mac it is now called ChatGPT. The Codex CLI alone also works (`npm i -g @openai/codex`, then `codex login`). Claudex 3.0 is checked with Codex 0.164 to 0.174, and with Antigravity 2.38.
- **For Gemini (optional): the Antigravity app**, signed in once with your Google account. It doesn't need to be open: Claudex starts Antigravity's agent itself.
- **Node.js 20 or newer** (`brew install node` on a Mac; one from nvm, fnm, asdf or mise is found too).
- **git.**

## Install (new)

1. Unzip so this folder ends up at `~/.claude/mods/claudex`: the folder holding `hooks/`, `scripts/` and `.claude-plugin/`.
2. Tell Claude Code to load it. In `~/.claude/settings.json`, add the `env` entry below (merge it into an `env` block you already have):

   ```json
   {
     "env": {
       "CLAUDE_CODE_PLUGIN_DIRS": "/Users/YOUR-NAME/.claude/mods/claudex"
     }
   }
   ```

   On Windows the path is `C:\\Users\\YOUR-NAME\\.claude\\mods\\claudex`.
3. Restart Claude Code and start a new chat. The Claudex line appears above the prompt after your first message, and `/claudex` opens the pane.

Codex only runs when you ask for it: from the pane (every start has a confirm step), or by asking Claude to use Codex.

## Upgrading

From an earlier Claudex: replace the `~/.claude/mods/claudex` folder with this one (or `git pull` in it) and restart Claude Code.

### From the Codex mod (1.x, 2.0 or 2.1)

Claudex replaces the Codex mod. Your history, model picks and every chat's conversations come over by themselves the first time Claudex starts; nothing of the old mod is changed or deleted.

1. Let any Codex run finish (or stop it).
2. Unzip Claudex to `~/.claude/mods/claudex`, beside the old `~/.claude/mods/codex`.
3. In `~/.claude/settings.json`, change `CLAUDE_CODE_PLUGIN_DIRS` from the old folder to the new one: `/Users/YOUR-NAME/.claude/mods/codex` becomes `/Users/YOUR-NAME/.claude/mods/claudex`. If the value lists several folders, change only that one (they are separated by `:` on a Mac and `;` on Windows). Do not load both: they are the same mod under two names.
4. Restart Claude Code. Your conversations show in `/claudex` (pick "All chats" to see every chat's), and its tools are now `mcp__claudex__…` instead of `mcp__codex__…`.
5. Run `node scripts/smoke.mjs` from `~/.claude/mods/claudex` to check it reaches your Codex.
6. Once you are happy, you can delete `~/.claude/mods/codex`. Leave `~/.claude/codex-mod` until any old tasks you still want are applied: Claudex can still apply and clean up tasks whose worktrees are there.

You can also just hand Claude the zip and say: "Install this Claudex mod in place of my Codex mod, following its INSTALL.md".

## Check it works

After installing, and whenever the Codex app updates, run the smoke test from this folder:

```
node scripts/smoke.mjs
```

It checks, against your real Codex, that it starts, that you are signed in, your usage (and any free resets), which models it offers (Claudex's default among them), that it takes the requests that carry a conversation on, start a task from a review and read a thread's cost, and that it still accepts everything Claudex sends. No model runs, so it costs nothing. `node scripts/smoke.mjs --turn` also runs one tiny turn (a few thousand tokens of your plan). Each line says PASS or FAIL; a NOTE says when your Codex is newer than the one Claudex was checked with.

## Optional, per project

- **Visual reviews and councils on a page** (screenshots of it) need Playwright in the project (`npm i -D playwright`), plus Chrome or Edge, and the dev server running.
- **WebP copies of pictures** need `sharp` in the project. Most web projects have it already. Cut-outs need nothing extra: Codex paints them transparent, or the mod keys out the magenta itself.

## Where things live

- `~/.claude/claudex`: history shared between chats, task worktrees and patches, screenshots, the mascot art cache.
- `~/.claude/claudex/gemini`: Gemini's conversations, each in a folder of its own. Those unused for 30 days, and the oldest beyond 1 GB, are cleared once a day.
- `~/.claude/codex-mod`: the old Codex mod's (read once when Claudex first starts, never changed).
- `~/.codex`: Codex's own sign-in, sessions and usage.

## If something's off

- **"Node.js is needed"**: install Node. On a Mac the desktop app does not see your shell's PATH, so Claudex asks your shell (zsh, then bash) where `node` is, then looks in Homebrew's folders; if yours is somewhere a new terminal does not find it, link it into `/usr/local/bin`.
- **"The Codex app was not found"**: install the Codex app, or the CLI on PATH, and sign in. On a Mac the app is `ChatGPT.app` (it was `Codex.app`, which is found too); the older ChatGPT chat app has no Codex in it.
- **"Codex could not be reached (start): …"**: the Codex binary would not start. On a Mac, open the Codex app once so macOS lets its CLI run; then run `node scripts/smoke.mjs` to see what fails.
- **Two Codex lines above the prompt**: both the old mod and Claudex are loaded; point `CLAUDE_CODE_PLUGIN_DIRS` at `claudex` only.
- **"Codex is ignoring 1 unrecognized configuration setting"**: a key in your own Codex config (`~/.codex/config.toml`, or the project's `.codex/config.toml`) that your Codex no longer reads. The warning names the file and the key; remove or rename that key. It doesn't stop the run.
- **After a Codex update**: Claudex finds the updated app by itself, with no restart. If something still fails, run `node scripts/smoke.mjs` and send the FAIL lines.
- **"… isn't available to your Codex account"**: the model picked on the board isn't on your plan; pick another.
- **"Your Codex usage limit is reached"**: the message says when the window resets. If you have a free usage reset, the board's **Reset** row offers it (it asks you to confirm first).
- **"Codex's sign-in has expired"**: open the Codex app and sign in again.
- **A round says it "started a fresh one with a summary"**: Codex couldn't reopen that conversation (the model provider changed, or its session is gone), so Claudex carried on in a new one instead of failing.
- **To remove it**: delete the `env` entry and the folder.
