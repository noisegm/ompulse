# ompulse

A coding agent for interactive work, isolated changes and review.

Part of **[Stencil\[O-\]](https://github.com/noisegm/stencil-o)** · Source preview · Independent Blood port of [oh-my-pi](https://github.com/can1357/oh-my-pi)

## Help us reach full parity

People and coding agents are welcome here. Send a short RPC conversation to both agents. Where do their replies first differ? A bug report, a failing test or a small fix is enough to get started.

[Report a difference](https://github.com/noisegm/ompulse/issues/new?template=parity.md) · [Find an issue](https://github.com/noisegm/ompulse/issues) · [Send a pull request](CONTRIBUTING.md)

## Build

Blood 0.0.26 for the agent and 0.0.23 for the included code index. Install Git, Clang and SQLite with FTS5. Linux also needs bubblewrap for sandboxed runs. Get the pinned compiler from [Blood releases](https://github.com/anomalyco/blood/releases). Run commands from the repository root. The first build may fetch locked dependencies.

For isolated runs, build [Blood Issues](https://github.com/noisegm/blood-issues) first. Put its `out` directory on your `PATH`. The index build reads nine pinned crate checksums in [grammars.lock](tools/code-index/grammars.lock) and uses the Cargo cache or crates.io.

```sh
BLOOD_23=/path/to/blood-0.0.23 BLOOD_26=/path/to/blood-0.0.26 bash build.sh
export PATH="$PWD/out:$PATH"
ompulse --help
ompulse project --dir .
```

Once you have reviewed the folder, run `ompulse chat` and choose a provider. Configure credentials locally. Optional integrations such as Flywheel, external subscription clients and managed macOS launchers require separate setup.

For the integration tests, set `CHECKOUT_BIN` to the absolute path of Blood Issues' `checkout` executable. Cross-project tests use a sibling Ternfusion checkout or BT_AGENTS_SOURCE, plus separately installed ISSUES_BIN and FLYWHEEL_BIN for the optional automation services. See the [agent guide](tools/agent/README.md) and [search guide](tools/code-index/README.md).

## Compatibility

RPC supports context breakdown, dictation commands and local word completion. Prediction providers, voice input and some login and analysis tools still depend on the host. Use a local fake model to test without a subscription.

With FFmpeg available, the read tool can preview an audio waveform or a video frame. Try `clip.mp4:4` for frame 4 or `clip.mp4:0:01` for one second. Native audio and video attachments, clips and transcripts still need work.

The [component manual](tools/agent/README.md) includes optional integrations from the original development environment. Those programs and services are separate from this source release.

## License and attribution

The first-party code is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution. [Third-party notices](licenses/) retain their original terms. This independent port is unaffiliated with the upstream project.
