# Reproducible VHS demo for README.md (hero GIF, <= 500 KB).
# Run from the repository root after `npx vp pack`:
#   VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs assets/tapes/hero.tape

Output assets/demo-hero.gif
Source assets/tapes/common.tape

Hide
Type@1ms `export DEMO_DIR="$PWD/.tmp/demo-fixtures/hero" && node "$PWD/assets/tapes/setup.mjs" hero "$DEMO_DIR" && for v in "${!OWNCTX_@}"; do unset "$v"; done && export PATH="$DEMO_DIR/bin:$PATH" HOME="$DEMO_DIR/home" XDG_CONFIG_HOME="$DEMO_DIR/config" XDG_CACHE_HOME="$DEMO_DIR/cache" OWNCTX_NO_SYSTEM_CONFIG=1 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0="url.file://$DEMO_DIR/catalog.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/ownctx/catalog.git" GIT_CONFIG_KEY_1="url.file://$DEMO_DIR/templates.git.insteadOf" GIT_CONFIG_VALUE_1="https://github.com/ownctx/templates.git" && cd "$DEMO_DIR/my-app" && export PS1='\[\e[90m\]my-app\[\e[0m\] \[\e[36m\]\$\[\e[0m\] ' && clear`
Enter
Sleep 2.5s
Show

Sleep 400ms
Type "npx ownctx install"
Enter
Sleep 2.2s

# Template: pause to show [official] badges, then select spec-driven
Sleep 1.2s
Enter
Sleep 1.8s

# Harnesses: keep neutral default (agentsmd)
Enter
Sleep 700ms

# Mode: keep rulesync
Enter
Sleep 700ms

# rulesync channel: keep repo
Enter
Sleep 700ms

# Generated files: accept default
Enter
Sleep 700ms

# Modules: accept default
Enter
Sleep 700ms

# Variables: accept detected defaults (my-app, changes, .tmp)
Enter
Sleep 450ms
Enter
Sleep 450ms
Enter
Sleep 2s

# Preview: pause to display color-coded file list, then confirm
Sleep 1.4s
Enter
Sleep 3.2s

# Confirm healthy state with ownctx status
Type "npx ownctx status"
Enter
Sleep 2.4s
