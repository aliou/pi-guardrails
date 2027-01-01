setup() {
  export HOME="$BATS_TEST_TMPDIR" TMUX_TMPDIR="$BATS_TEST_TMPDIR"
  export PI_CODING_AGENT_DIR="$HOME/agent" PI_OFFLINE=1 FORCE_COLOR=1
  export PATH="$PWD/node_modules/.bin:$PATH"
  mkdir -p "$HOME"/{agent/extensions,project/build,outside}
  touch "$HOME/agent/events"
  cat > "$HOME/agent/settings.json" <<JSON
{
  "enabledModels": ["faux/faux"],
  "packages": ["$PWD"],
  "extensions": ["$PWD/e2e/extension.ts"]
}
JSON
  cat > "$HOME/agent/extensions/guardrails.json" <<JSON
{
  "onboarding": { "completed": true },
  "features": { "pathAccess": true },
  "prompts": { "inputGuardMs": 0 }
}
JSON
  cd "$HOME/project"
  tmux new-session -d -x 100 -y 50 pi
  see "~/project"
}

teardown() {
  tmux kill-server
}

ask() {
  tmux set-buffer "$1"
  tmux paste-buffer -p
  tmux send-keys Enter
}

press() {
  tmux send-keys "$@"
}

see() {
  for _ in {1..100}; do
    screen=$(tmux capture-pane -p)
    [[ $screen == *"$1"* ]] && return
    sleep 0.1
  done
  printf 'Expected to see: %s\n%s\n' "$1" "$screen"
  return 1
}

events() {
  diff <(for event; do echo "$event"; done) "$HOME/agent/events"
}
