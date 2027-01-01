# ompulse

A coding agent for interactive work, isolated changes and review.

Part of **[Stencil\[O-\]](https://github.com/noisegm/stencil-o)** · Source preview · Independent Blood port of [oh-my-pi](https://github.com/can1357/oh-my-pi)

## Build

Blood 0.0.26 for the agent and 0.0.23 for the included code index. Install Git, Clang and SQLite with FTS5. Linux also needs bubblewrap for sandboxed runs. Get the pinned compiler from [Blood releases](https://github.com/anomalyco/blood/releases). Run commands from the repository root. The first build may fetch locked dependencies.

For isolated runs, build [Blood Issues](https://github.com/noisegm/blood-issues) first. Put its `out` directory on your `PATH`. The index build reads nine pinned crate checksums in [grammars.lock](tools/code-index/grammars.lock) and uses the Cargo cache or crates.io.

```sh
BLOOD_23=/path/to/blood-0.0.23 BLOOD_26=/path/to/blood-0.0.26 bash build.sh
export PATH="$PWD/out:$PATH"
ompulse --help
ompulse project --dir .
```

Once you have reviewed the folder, run `ompulse chat` and choose a provider. The same executable is available as `code-agent` for clients such as Ternfusion. Configure credentials locally. Optional integrations such as Flywheel, external subscription clients and managed macOS launchers require separate setup.

For the integration tests, set `CHECKOUT_BIN` to the absolute path of Blood Issues' `checkout` executable. Cross-project tests use a sibling Ternfusion checkout or BT_AGENTS_SOURCE, plus separately installed ISSUES_BIN and FLYWHEEL_BIN for the optional automation services. See the [agent guide](tools/agent/README.md) and [search guide](tools/code-index/README.md).

## Compatibility

RPC dictation, retry cancellation and word prediction differ from upstream. The read tool lacks equivalent audio and video support. Some analysis and login flows depend on third-party programs.

The [component manual](tools/agent/README.md) includes optional integrations from the original development environment. Those programs and services are separate from this source release.

## License and attribution

The first-party code is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution. [Third-party notices](licenses/) retain their original terms. This independent port is unaffiliated with the upstream project.
