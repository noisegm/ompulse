# ompulse

A coding agent for interactive work, isolated changes and review.

Part of **[Stencil\[O-\]](https://github.com/noisegm/stencil-o)** · Source preview · Independent Blood port of [oh-my-pi](https://github.com/can1357/oh-my-pi)

## Help us reach full parity

People and coding agents are welcome here. Send a short RPC conversation to both agents. Where do their replies first differ? A bug report, a failing test or a small fix is enough to get started.

[Report a difference](https://github.com/noisegm/ompulse/issues/new?template=parity.md) · [Find an issue](https://github.com/noisegm/ompulse/issues) · [Send a pull request](CONTRIBUTING.md)

## Install

This installs ompulse and [Blood Issues](https://github.com/noisegm/blood-issues), which ompulse uses for isolated changes, on Apple Silicon Macs (macOS 15 or later) and on Linux. You need no compiler.

```sh
curl -fsSL https://raw.githubusercontent.com/noisegm/stencil-o/main/install.sh | sh -s -- ompulse blood-issues
```

Then start it in a project folder with `ompulse chat`. Run the same line to update. See [what the installer does](https://github.com/noisegm/stencil-o#install) and how to remove it.

## Build

Install [Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30) for both the agent and the included code index. Put `blood` on your `PATH` or set `BLOOD_30` to its absolute path. Run commands from the repository root. The build runs `blood pkg fetch` in both packages to verify the locked dependencies and populate a fresh cache. For an offline build, prepare the Blood package cache and Cargo grammar archives first.

You also need Git, Clang and SQLite with FTS5, the trigram tokenizer and `contentless_delete`. On ARM64 use Apple Clang 17+ or upstream Clang 18+. Linux needs SQLite development headers and bubblewrap for sandboxed runs.

For isolated runs, build [Blood Issues](https://github.com/noisegm/blood-issues) first. Put its `out` directory on your `PATH`. The index build reads nine pinned crate checksums in [grammars.lock](tools/code-index/grammars.lock) and uses the Cargo cache or crates.io.

```sh
bash build.sh
export PATH="$PWD/out:$PATH"
ompulse --help
ompulse project --dir .
```

Once you have reviewed the folder, run `ompulse chat` and choose a provider. Configure credentials locally. Optional integrations such as Flywheel, external subscription clients and managed macOS launchers require separate setup.

For the integration tests, set `CHECKOUT_BIN` to the absolute path of Blood Issues' `checkout` executable. Cross-project tests use a sibling Ternfusion checkout or BT_AGENTS_SOURCE, plus separately installed ISSUES_BIN and FLYWHEEL_BIN for the optional automation services. See the [agent guide](tools/agent/README.md) and [search guide](tools/code-index/README.md).

Command tracing needs Bash 5 or later. On macOS, set `shellPath` to the absolute path of a newer Bash. To exercise the tracing tests with that shell, set `AGENT_TEST_BASH` to the same path when running `tools/agent/shell-drawn.test.mjs`.

## Compatibility

RPC supports context breakdown, dictation commands and local word completion. Prediction providers, voice input and some login and analysis tools still depend on the host. Use a local fake model to test without a subscription.

With FFmpeg and ffprobe on PATH, the read tool can preview local video as a six-frame grid and audio as a waveform. For a single video frame, use `clip.mp4:4`, `clip.mp4:f4` or `clip.mp4:frame4`. To seek by time, use `clip.mp4:0:01.5` or `clip.mp4:1.5s`. A range such as `clip.mp4:5-10` or `voice.aiff:1m-1m5s` limits the preview. Integers in ranges are seconds. Previews are PNG images. For a transcript, use `voice.aiff:transcript` or `clip.mp4:5-10:transcript`. Set `voice.transcribe` in your own settings to a local command that prints text. The command runs inside the read sandbox and receives a 16 kHz mono WAV at `$FILE`, the selected `$LANGUAGE` and the starting time in seconds at `$OFFSET`. Reads accept up to 20 minutes and skip the command for silence. Native audio and video attachments, playable clips and model-generated transcripts still need work.

The [component manual](tools/agent/README.md) includes optional integrations from the original development environment. Those programs and services are separate from this source release.

## License and attribution

The first-party code is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution. [Third-party notices](licenses/) retain their original terms. This independent port is unaffiliated with the upstream project.
