# Themes: the Hive tab's picture

A theme draws the agent sessions and the owner's growth tree on the Hive tab, and gives the words that go with its
picture. The owner picks one in the store's `settings.json`:

    {"theme": "hive"}

There are two: `hive` (the default) and `antfarm` (the sessions as anthills over their anthomes, the director a pile of
fruit at the tree's foot). The app loads `themes/<theme>/`. A theme that is missing, broken, or made for another contract falls back to `hive`,
and the Hive tab says why at its top. This folder can become a separate repository, added as a submodule at the same
path (`themes/`): nothing in the app names a theme's files but the theme's own `theme.json`.

The weekly usage also sets the season (`sky.season` below): spring up to 25%, summer to 50%, autumn to 75%, winter
after that. The owner moves those bounds in `settings.json` (three increasing percentages between 0 and 100):

    {"seasons": [25, 50, 75]}

## What the app keeps, and what a theme does

| The app (`sessions.js`, `growth.js`, `app.js`) | The theme |
|---|---|
| Reads the ledger: status, messages, tasks, usage, priorities | Draws the snapshot it is handed |
| Each session's role, priority, mood and order; which sessions are the maintainer, GOD and the triage owl | Where and how each session is drawn, and how it moves |
| The night and the lamp (from the weekly usage) | The sky, the sun, the night |
| The tree's growth (`growth.derive`) and its drawing kit | Where the tree stands, and the camera over the scene |
| The info line for whatever is hovered or tapped, the page round the picture | Its tap targets, and which one is hovered or tapped |

## A theme's folder

    themes/<name>/
      theme.json
      <scripts>.js
      <styles>.css

`theme.json`:

```json
{
 "name": "hive",
 "title": "The hive",
 "contract": 1,
 "scripts": ["hive.js", "scene.js", "theme.js"],
 "styles": ["theme.css"],
 "vocabulary": {"tab": "Hive", "...": "..."}
}
```

- `name` is the folder's name; `contract` the contract version below (this app speaks **1**).
- `scripts` load in order, each after the one before; the last one is the theme's entry. Every `.js` in the folder is
  listed, and every file listed is a plain path inside the folder.
- `styles` (optional) are added to the page; only the chosen theme's apply. They may use the app's colour variables
  (`--line`, `--soft`, `--ink`, `--muted`).

Each script registers itself under `LoopThemes.<name>`, the only global it may use; the entry sets
`LoopThemes.<name>.theme = {mount, update, unmount}`. In Node a script exports itself instead (`module.exports`), and
it `require`s only its own folder's files.

**A theme runs with the owner's GitHub token in the same page**, so the app's tests (`tests/themes.test.js`) check that
a theme's scripts name no app global or other theme, use no network (`fetch`, `XMLHttpRequest`...), no storage but
the api's, and no code built from strings. A theme PR is reviewed as **high**.

## The entry

```js
LoopThemes.<name>.theme = {
  mount(container, snapshot, api),   // draw into container (an empty <div>), start any animation
  update(snapshot),                  // the ledger changed: redraw, keeping the camera and a tapped session's info
  unmount(),                         // stop: timers, animation frames, listeners on window or document
};
```

The app mounts the theme the first time the Hive tab draws, and calls `update` on every later draw. It keeps the
container across draws (leaving the tab takes it off the page; coming back puts it back and calls `update`). When the
owner picks another theme, the app calls `unmount` and mounts the new one in a new container.

## The snapshot

Plain data (JSON-safe), built by `sessions.js` `snapshot()`:

```js
{
  sessions: [{                // in the app's order: role (loop, implement, high, med, low), then blocked, working,
                              // quiet, then name
    name,                     // the session's name
    role,                     // 'loop' (the director), 'implement', 'high', 'med' or 'low'
    mood,                     // 'working', 'blocked' (waiting on the owner) or 'quiet' (stalled or stopped)
    tokens,                   // tokens since the weekly reset, or null
    idle,                     // true: idle with work (a task to do, neither working nor blocked)
    ghost,                    // true: named in messages but missing from the status
    asleep,                   // while the usage hold is on: true, or false for a woken, working session; else null
  }],
  colours: {loop, implement, high, med, low},   // each role's colour, as the app shows it everywhere
  maintainer: {name, at} | null,                // the maintainer, and the session it is working with (null: the director)
  profiler: {name} | null,                      // GOD, which profiles the agent setup
  triage: {name} | null,                        // the issue triage session (the owl)
  messages: [{a, b, count}],                    // pairs of sessions that messaged (of the last 50), both in sessions
  tasks: {total, queued: [{for, role, count}]}, // tasks to do or under way; queued by session, by name
  sky: {night, lamp, held, sunset,              // night: held, or the weekly usage at sunset % or more; lamp: at
        weekly: {pct, stale} | null,            //   night, the guard overridden or a session woken; weekly: the
        session: {pct, ahead} | null,           //   weekly usage; session: the 5-hour usage; season: spring,
        season, seasons},                       //   summer, autumn or winter (null with no weekly figure); seasons:
                                                //   the % where summer, autumn and winter begin (settings.json)
                                                // session.ahead: how many percentage points the 5-hour usage
                                                //   runs ahead of the time gone in its window (negative behind;
                                                //   null without a reset time)
  tree,                                         // growth.derive()'s state, for the growth kit
  branchNames,                                  // the owner asked for the branches' names
}
```

The maintainer, GOD and the triage owl are never in `sessions`, and their messages are left out of `messages`.

## The api

```js
api.show(target, tapped)   // -> true when the app has an info line for target (draw it as hovered or tapped),
                           //    false when it has none; show(null, true) clears it back to the hint
api.growth                 // the tree's drawing kit (growth.js): parts(state, opts), layout(state), treeScale(state),
                           //    rng(...), GULL, BIRD_INK, GULL_FILL, SEASON_LEAF (the leaves' [ink, fill] in each
                           //    season); so every theme draws the same tree. parts' opts.season colours its leaves
api.store.get(key)         // this device's storage, the theme's own keys only
api.store.set(key, value)
```

The theme decides hover and tap: a hover shows an info line until a tap pins one, a tap on open ground calls
`show(null, true)`, Escape does the same, and a tapped session stays pinned across `update`.

### Targets

| target | the info line |
|---|---|
| `{kind: 'session', name}` | the session: mood, role, usage, what it waits on, its message box |
| `{kind: 'focus', name}` | what the session is working on |
| `{kind: 'messages', a, b}` | the messages between a and b, one at a time |
| `{kind: 'maintainer'}`, `{kind: 'profiler'}`, `{kind: 'triage'}` | that session and its work |
| `{kind: 'usage'}` | every usage figure |
| `{kind: 'tree', part, id, branch}` | a part of the tree: the `data-k`, `data-i` and `data-b` of the growth kit's tap target |

## Vocabulary

Every word of the picture the app writes outside it. `{director}` is the director's name, `{tab}` the tab's name and
`{sunset}` the weekly usage at which night falls.

| key | where | the hive's |
|---|---|---|
| `tab` | the tab's name | Hive |
| `hint` | the info line before anything is tapped | Tap or hover the sun or moon (usage), ... |
| `director` | the director's info line | the queen ({director}) |
| `session` | a session's info line (`{role}`: its role's name) | {role} cluster |
| `maintainer`, `profiler`, `triage` | their info lines | the maintainer, a guard bee; ... |
| `triage_agent`, `triage_short` | the Issues tab | the triage owl; the owl |
| `tasks` | the director's info line, under the tasks queued | The flowers on the meadow are the agents' tasks, ... |
| `tasks_tab` | the Tasks tab | the flowers on the {tab} tab are the tasks queued or under way. |
| `legend` | under the picture | `[{term, text}, ...]` |

A legend entry is `{term, text}`, or `{term, roles: true}` for the role colours; `if` shows it only when the picture
has that part: `maintainer`, `profiler`, `triage`, `held` (night, the usage held), `night_unheld` (night past the
sunset) or `lamp`.

## Checks

    node --test tests/
    python tests/app_check.py --loop <data repo>/bin/loop

`tests/themes.test.js` checks every theme folder: its `theme.json`, its files, what its scripts reach, and its entry.
