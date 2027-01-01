load helper

@test "an ordinary command runs without a prompt" {
  ask "mkdir ordinary"
  see "turn 1 done"
  events
  [ -d ordinary ]
}

@test "allow once runs the command" {
  ask "rm -rf build"
  see "Dangerous Command Detected"
  see "This command contains recursive force delete:"
  press y
  see "turn 1 done"
  events risk:detected prompt:opened prompt:closed
  [ ! -d build ]
}

@test "allow for session runs the same command again without a prompt" {
  ask "rm -rf build"
  see "a: session"
  press a
  see "turn 1 done"
  mkdir build
  ask "rm -rf build"
  see "turn 2 done"
  events risk:detected prompt:opened prompt:closed
  [ ! -d build ]
}

@test "deny blocks the command" {
  ask "rm -rf build"
  see "n/esc: deny"
  press n
  see "User denied dangerous command"
  see "turn 1 done"
  events risk:detected prompt:opened prompt:closed "action:blocked user"
  [ -d build ]
}

@test "decline and stop blocks the command and ends the turn" {
  ask "rm -rf build"
  see "s: decline & stop"
  press s
  see "Error: This operation was aborted"
  events risk:detected prompt:opened prompt:closed "action:blocked user-stop"
  [ -d build ]
}

@test "a long command opens at the first dangerous line and scrolls to the next" {
  mkdir logs
  ask "$(seq -f "echo step %g" 19)
rm -rf build
$(seq -f "echo step %g" 21 39)
rm -rf logs"
  see " 20 rm -rf build"
  press -N 10 Down
  see " 40 rm -rf logs"
  press y
  see "turn 1 done"
  events risk:detected prompt:opened prompt:closed
  [ ! -d build ]
  [ ! -d logs ]
}
