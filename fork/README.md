# This fork

Upstream T3 Code plus a short stack of commits on the `stack` branch, replayed on
upstream with a rebase (never a merge). `git log <base>..stack` is the full list of
what differs; there is no other record. Everything under `fork/` exists only here.

## Rebuild both apps

```sh
fork/all.sh            # from the devbox, on the stack branch
```

It rebases and pushes the stack once, then runs `fork/ios.sh` and `fork/mac.sh` (below)
at the same time. Each script alone does its own rebase, so two run by hand would race.

## Rebuild the iPhone app

```sh
fork/ios.sh            # from the devbox, on the stack branch
```

It rebases the stack onto the base, runs the checks and pushes `stack` to `origin`
(a force push, because the rebase rewrites it). It then starts
`.github/workflows/fork-ios.yml`, which compiles an unsigned Release app on a
GitHub-hosted Mac in about 25 minutes. When the native fingerprint (the hash
`mobile:install` uses) matches a build it kept, the script skips that wait: it builds
the JavaScript bundle in a clean checkout (`../t3code-ios-build`) and swaps it into the
kept app, in a few minutes. `T3FORK_FULL=1` forces the hosted build. The script then
downloads or patches the app, signs it on the
13" MacBook with the team's development certificate and installs it on the phone
over Wi-Fi. That Mac must be awake and logged in. A rebase conflict stops it:
resolve, `git rebase --continue`, run it again.

When the phone is locked or not on the Mac's network, the script serves the signed
build from the devbox and prints a tailnet link instead. Open it on the phone with
Tailscale on and tap Install, or let `fork/ios.sh retry` install it once the phone
is unlocked.

The compile is hosted because upstream's native code needs a newer Xcode (26.6 works) and
that Mac is held at 26.3 by macOS 15. Once it runs a newer macOS and Xcode, the
build can move back onto it and the workflow can go.

The push has to go over SSH (`git remote set-url --push origin git@github.com:eduwass/t3code.git`):
upstream edits its workflow files, and GitHub rejects those from the `gh` HTTPS token.

`fork/ios.sh status` exits 0 when the installed build matches the server, 1 when
the server has moved on, and 2 when the protocol version changed, which is the
case where the app refuses to connect until it is rebuilt.

## Which upstream commit

The base is the nightly tag the running devbox server is on (`fork/ios.sh tag`), so the app
and the server share one set of contracts. The app refuses a server whose
`ORCHESTRATION_PROTOCOL_VERSION` differs; within one protocol version, upstream's App Store
build runs against older and newer servers alike. Pass another ref to override:
`fork/ios.sh rebuild upstream/main`.

The base is stamped into the build number: `20261013.3042` is
`v0.0.46-nightly.20261013.3042`, and a third component counts commits past that
tag. To read it off the phone:

```sh
ssh eduwass@macbook-pro xcrun devicectl device info apps \
  --device "iPhone 13 Pro Max de Edu" --bundle-id com.eduwass.t3code
```

`git config fork-ios.installed` holds the same commit on the devbox.

## What the build is

Upstream's Nightly variant with its Personal Team switch, signed by team
`U5XY5MYRXF` under `com.eduwass.t3code` with a development profile that expires
on 2027-10-14, so it sits beside the App Store app as
"T3 Code Preview". That switch leaves out the widgets, the share extension, push
notifications and Sign in with Apple. Over-the-air updates are off, since they
would swap the fork's JavaScript for upstream's.

Cloud dictation is upstream's: Settings, Voice, then Cloud providers under the
devbox environment. It uses OpenRouter, with the key saved on the devbox server.

## Rebuild the Mac app

```sh
fork/mac.sh            # from the devbox, on the stack branch
```

T3 Space is the desktop app with the fork's patches, installed on the MacBook
Max beside the official T3 Code as `/Applications/T3 Space (Nightly).app`. It has its own app
ID (`com.eduwass.t3space`), profile and T3 home (`~/.t3space`), and registers
`t3space://` rather than `t3code://`, so it cannot touch the official app's
state or take its sign-in links. Turn off its local environment in Settings
and pair it with the devbox server, the same way as the official app.

`fork/mac.sh install` installs the newest finished build again, for when the Mac
was asleep during a rebuild. `fork/mac.sh status` says whether the installed
build is behind the server, and `fork/mac.sh rollback` puts the previous build
back.

The script rebases the stack onto the nightly the devbox server runs, runs the
checks, pushes `stack`, then pushes the same commit to `mac/<version>`. That
push starts `.github/workflows/fork-mac.yml`, which packages an unsigned arm64
app on a GitHub-hosted Mac. The script downloads it, deletes the branch and hands it to
`fork/mac-install.sh` on the Mac, which signs it ad hoc and replaces the app in
`/Applications`. It never quits T3 Space: while the app is open the new build
waits and goes in when it quits, so your windows stay put. Meanwhile the sidebar's
update pill shows the waiting build; clicking it restarts T3 Space into it.
The build has no update feed, so it never updates itself into the official app.

## Omarchy desktop

Run `fork/omarchy.sh` on devbox to build the latest published `origin/stack` and
install it on `omarchypc`. It does not rebase or update upstream. Builds happen in
`~/Sites/t3code-omarchy-build`; unchanged commits reuse their completed artifact.
Launch **T3 Space** from the Omarchy app menu. `fork/omarchy-check.py` verifies the
installation and app-specific Command mappings without sending keystrokes.

The devbox user timer `t3space-omarchy.timer` runs at 05:00 Europe/Andorra daily.
It retries a failed run twice, 30 minutes apart. Run it now with
`systemctl --user start t3space-omarchy.service`; read its journal with
`journalctl --user -u t3space-omarchy.service`. Disable the timer to stop daily updates.

Each run refreshes portable preferences, local keybindings and saved views from
MacBook Max. If the Mac sleeps, it keeps the previous snapshot. Updates and
settings take effect at the next app launch; a running app is left open. Linux
window coordinates and credentials stay local. Both desktop clients connect to
the same devbox environment, which supplies their shared action keybindings.

## Window views

Each T3 Space window shows its own set of projects. The sidebar's project
filter menu picks only some, or all except some (tick the checkboxes), and saves
the pick as a named view; the dot next to the wordmark shows the view's color
and name, and opens that menu. File > New Window (Cmd+Ctrl+N) opens a window with the focused window's
view, Cmd+Ctrl+1…9 open the saved views in order, the command palette has
"New window" sections when you search, and right-clicking T3 Space in the Dock
lists the saved views. The window shortcuts are set in Settings > Keybindings >
Windows; they are kept on this Mac, since the server has no window commands.

Links open a window with a view, so automations can too:

```sh
open "t3space://window?view=Work"                      # a saved view, by name
open "t3space://window?only=goldflower"                 # projects by sidebar name
open "t3space://window?except=eventintel,goldflower"
```

A new window opens on the current macOS Space, so a script that switches to a
Space and then opens its link fills that Space with the right window.

## Run the fork's server on the devbox

```sh
fork/server.sh            # from the devbox: build origin/stack and switch the server to it
```

Server-side fork features (Paper) only run when the devbox server is the fork's
build. The script builds it in a separate checkout (`../t3code-server-build`),
names it after its base nightly with the run number past 900000
(`0.1.8-nightly.20261107.900001`), and switches the service to it with `t3 update`
from a feed served only for that call. The switch restarts the server, dropping
running turns, terminals and connected apps; if the new build fails to start, it
rolls back by itself.

`t3 update` refuses to move a fork build back to upstream (that drops the fork's server
features and logs out paired devices; `T3_LEAVE_FORK=1` overrides it), so update
with `fork/catchup.sh start` instead: it rebases the stack onto the newest nightly,
builds both apps, then rebuilds and switches the server. The upkeep task runs it daily.
For 18 hours after that, the same job retries every 10 minutes the installs a locked
phone or an asleep Mac missed. A rebase conflict or a failed server switch opens a
T3 thread that fixes it, or asks. The app builds see the fork server's
made-up version and stay on the base the stack is on.
The Paper Desktop command lives in `~/.config/systemd/user/t3code.service.d/paper.conf`.
