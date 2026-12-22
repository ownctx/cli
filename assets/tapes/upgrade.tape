# Reproducible VHS demo for docs/upgrade.md (animated WebP, <= 400 KB).
# Run from the repository root after `npx vp pack`:
#   VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs assets/tapes/upgrade.tape

Output assets/demo-upgrade.webp
Source assets/tapes/common.tape

Hide
Type@1ms `export DEMO_DIR="$PWD/.tmp/demo-fixtures/upgrade" && node "$PWD/assets/tapes/setup.mjs" upgrade "$DEMO_DIR" && for v in "${!OWNCTX_@}"; do unset "$v"; done && export PATH="$DEMO_DIR/bin:$PATH" HOME="$DEMO_DIR/home" XDG_CONFIG_HOME="$DEMO_DIR/config" XDG_CACHE_HOME="$DEMO_DIR/cache" OWNCTX_NO_SYSTEM_CONFIG=1 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0="url.file://$DEMO_DIR/catalog.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/ownctx/catalog.git" GIT_CONFIG_KEY_1="url.file://$DEMO_DIR/templates.git.insteadOf" GIT_CONFIG_VALUE_1="https://github.com/ownctx/templates.git" && cd "$DEMO_DIR/my-app" && export PS1='\[\e[90m\]my-app\[\e[0m\] \[\e[36m\]\$\[\e[0m\] ' && clear`
Enter
Sleep 4s
Show

Sleep 400ms
Type "git log -2 --oneline"
Enter
Sleep 1s

Type "npx ownctx upgrade"
Enter
Sleep 2.8s

# Pause to show 3-way merge summary + color-coded preview, then confirm
Sleep 1.5s
Enter
Sleep 2.2s

# Confirm local team edit survived the 3-way merge
Type "tail -n 3 CLAUDE.md"
Enter
Sleep 2.5s
