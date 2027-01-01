load helper

@test "allowing a folder for the session gives access to its other files" {
  touch ../outside/first ../outside/second
  ask "cp ../outside/first ."
  see "Outside Workspace Access"
  see "Path: ~/outside/first"
  press Down Down Down Enter
  see "turn 1 done"
  ask "cp ../outside/second ."
  see "turn 2 done"
  events prompt:opened prompt:closed
  [ -f first ]
  [ -f second ]
}

@test "deny blocks access outside the project" {
  touch ../outside/first
  ask "cp ../outside/first ."
  see "Outside Workspace Access"
  press Down Down Down Down Down Enter
  see "User denied access outside working directory"
  see "turn 1 done"
  events prompt:opened prompt:closed "action:blocked user"
  [ ! -f first ]
}
