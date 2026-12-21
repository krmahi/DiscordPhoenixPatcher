# Discord Phoenix Patcher

A tool to get a working Discord Phoenix build for desktop and Android.

It downloads Phoenix from Discord's servers and patches out the account access gate. The build is otherwise identical to Discord's release, apart from a small provider that restores Android rich presence.

Based on [Vendicated/DiscordPhoenixPatcher](https://github.com/Vendicated/DiscordPhoenixPatcher) and [thororen1234/DiscordPhoenixPatcher](https://github.com/thororen1234/DiscordPhoenixPatcher), with fixes for Experiments on newer Phoenix builds.

## Setup

1. Install [Node.js](https://nodejs.org/en/download) 24 or newer and [pnpm](https://pnpm.io/installation).
2. Clone the repo and install dependencies:

```sh
git clone https://github.com/krmahi/DiscordPhoenixPatcher.git
cd DiscordPhoenixPatcher
pnpm install
```

## Website

```sh
pnpm dev
```

Then open http://localhost:4321. On start it fetches the latest builds from [versions.thororen.com](https://versions.thororen.com/index), so new releases show up without updating the repo. If that site is unreachable, it uses the saved list. Restart `pnpm dev` to pick up builds released since it started.

## Command line

The scripts use the saved build list. Refresh it first to get the newest builds:

```sh
pnpm update-releases
```

### Desktop

```sh
node scripts/patchDesktop.ts
```

It prints the folder containing the built app. Keep all files in it together.

- `--channel stable|ptb|canary|development` chooses the branch. The default is `canary`.
- `--version VERSION` picks an exact build.
- `--platform linux|osx|win` and `--architecture x64|arm64` build for another computer.
- `--no-experiments` skips enabling Experiments in Settings. It is on by default; if that patch fails, the build continues with a warning.

| Channel     | Windows                  | macOS                     | Linux                    |
| ----------- | ------------------------ | ------------------------- | ------------------------ |
| Stable      | `Discord.exe`            | `Discord.app`             | `bin/Discord`            |
| PTB         | `DiscordPTB.exe`         | `DiscordPTB.app`          | `bin/DiscordPTB`         |
| Canary      | `DiscordCanary.exe`      | `DiscordCanary.app`       | `bin/DiscordCanary`      |
| Development | `DiscordDevelopment.exe` | `Discord Development.app` | `bin/DiscordDevelopment` |

Some builds use `Discord Phoenix.app` on macOS or `bin/discord-phoenix` on Linux instead.

To patch an already downloaded `full.distro` (works offline):

```sh
node scripts/patchDesktop.ts --input full.distro --sha256 sha256-... --output discord-phoenix
```

To patch an executable you already extracted from a `full.distro` (access gate and Experiments):

```sh
node scripts/patchExecutable.ts --input DiscordDevelopment.exe --output DiscordDevelopment.exe
```

Use the same path for both to patch in place, `--force` to overwrite a different existing file, and `--no-experiments` to skip Experiments, `--no-krisp` to skip the noise suppression fix.

Newer builds check Krisp's signature in the media library (`discord_media_core.dll`, `libdiscord_media_core.dylib`) instead of the executable. Pass the install folder to patch the executable and the media library in one step:

```sh
node scripts/patchExecutable.ts --input "%LOCALAPPDATA%\Discord\phoenix-2.0.101989" --output "%LOCALAPPDATA%\Discord\phoenix-2.0.101989"
```

A different output folder gets only the patched files, at the same relative paths. Single files still work, including the media library on its own.

### Experiments only

If you already have Phoenix access, you can enable Experiments without patching the gate:

```sh
node scripts/patchExperimentSettings.ts ./DiscordPhoenix.AppImage ./output
```

It accepts x64 and ARM64 Phoenix executables for Windows, macOS and Linux, or a Linux AppImage (needs squashfs-tools).

### Android

```sh
node scripts/patchAndroid.ts --architecture arm64_v8a --density xxhdpi --language en --package com.discord.phoenix --output phoenix.apk
```

- `--channel alpha|beta|stable` chooses the release. The default is `alpha`.
- `--version CODE` picks an exact version code.
- Only builds with a base APK of at least 200 MiB are listed, since those are the Phoenix builds.
