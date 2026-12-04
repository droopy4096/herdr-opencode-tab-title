# herdr-opencode-tab-title

An [opencode](https://opencode.ai) TUI plugin that keeps the
[herdr](https://herdr.dev) tab it runs in labeled `<position>:<slug>`.

- `position` is the tab's 1-based place in its workspace, so the number matches
  herdr's indexed commands. It follows tabs being closed, created, or moved.
  It is optional: turn it off to get just `<slug>`.
- `slug` is the session title condensed to at most two meaningful words, for
  example `Rename herdr tab to opencode session` becomes `3:rename-herdr`.

The label follows the session shown in the TUI, including when you switch
sessions with `/sessions` or `/new`. Subagent (child) sessions never change it.

## Pausing: split tabs

When a herdr tab is split into several panes that each run opencode, one tab
title is ambiguous. Run the **Toggle herdr tab title** command, either the
`/herdr-tab` slash command or `ctrl+p` and "herdr tab title", in the session
that should not own the title.

- It pauses or resumes labeling for that opencode instance only. The state
  lives in memory, so a restarted opencode starts with labeling on.
- Pausing restores the label the tab had before this instance took it over,
  unless the label was changed by someone else since. Resuming relabels the tab
  from the current session title and position.
- A toast reports the new state. The command title does not change, because
  opencode does not refresh it after registration.
- With `scope: "workspace"`, pausing does not undo renames made to other tabs.

## Requirements

- herdr, with opencode running inside a herdr pane. The plugin reads
  `HERDR_ENV`, `HERDR_SOCKET_PATH`, and `HERDR_TAB_ID`, which herdr sets, and
  does nothing when they are missing.
- opencode with TUI plugin support (developed against 1.19.x, which uses the
  `tui(api, options)` plugin entry).
- No dependencies.

## Install

Clone the repository, then add the plugin to opencode's `tui.jsonc`
(`~/.config/opencode/tui.jsonc`) by path:

```jsonc
{
  "plugin": [
    "./herdr-tui-session.js",
    ["/path/to/herdr-opencode-tab-title/src/index.js", { "scope": "self", "words": 2, "index": true }]
  ]
}
```

The options object is optional. Restart opencode to load the plugin.

## Configuration

Environment variables override plugin options, which override the defaults.

| Option    | Environment variable                | Default | Description                                                                                                                  |
|-----------|-------------------------------------|---------|------------------------------------------------------------------------------------------------------------------------------|
| `scope`   | `OPENCODE_HERDR_TAB_TITLE_SCOPE`    | `self`  | `self` relabels only this tab. `workspace` also relabels the other tabs in the workspace to the same format, keeping their text. |
| `words`   | `OPENCODE_HERDR_TAB_TITLE_WORDS`    | `2`     | Words kept in the slug, from 1 to 6.                                                                                         |
| `index`   | `OPENCODE_HERDR_TAB_TITLE_INDEX`    | `true`  | Prefix the label with the tab's position (`3:slug`). Set to `false` (or `0`, `no`, `off`) for a bare `slug`.                 |
| `disable` | `OPENCODE_HERDR_TAB_TITLE_DISABLE`  | `false` | Turns the plugin off. The variable takes `1` to disable.                                                                     |

The `HERDR_ENV`, `HERDR_SOCKET_PATH`, `HERDR_TAB_ID`, and `HERDR_WORKSPACE_ID`
variables are set by herdr and read as inputs. They are not configuration.

## How it works

- The plugin watches the TUI route and `session.created` / `session.updated`
  events. It resolves the current session to its root and slugifies the title.
  Titles opencode has not generated yet (`New session - <timestamp>`) are
  ignored, so the tab keeps its old text until a real title exists.
- Slugs are lowercase, accent-free words joined by `-`, with filler words such
  as `to`, `the`, and `and` dropped.
- With `index` on, it subscribes to herdr's `tab.created`, `tab.closed`, and
  `tab.moved` events (plus `tab.renamed` for `scope: "workspace"`) and
  recomputes the position. The subscription reconnects with backoff if herdr
  restarts. With `index` off and `scope: "self"` it needs no subscription.
- Tabs are renamed only when the label actually differs, which keeps several
  instances in one workspace from fighting over a label.
- Tabs that carry only herdr's default label (a bare number) have no text and
  are never touched.

## Limitations

- The plugin owns the label of its tab. A label you set by hand is replaced the
  next time the session title or the tab layout changes.
- Only the opencode TUI plugin API v1 entry (`tui`) is implemented. The newer
  `setup` entry is not. The toggle command uses the v1 `api.command.register`,
  which opencode marks as deprecated in favor of its v2 keymap API.
- With `scope: "workspace"`, tabs not running this plugin are relabeled only
  while at least one instance is alive in that workspace. With `index` off, that
  strips the `N:` prefix from the labels of those tabs.

## Development

```sh
npm test
```

The tests run against an in-memory fake of herdr's socket API and need only
Node.js (tested on 22). The plugin was also checked by hand in a real opencode
1.19.6 TUI inside herdr: after the first reply generated a session title, the tab was relabeled
`N:<slug>`. `/herdr-tab` then paused labeling (the tab went back to its
original label, with no slug and no index), the label stayed untouched while
other tabs changed, and running it again restored `N:<slug>`.

## License

[GPL-3.0-only](LICENSE).
