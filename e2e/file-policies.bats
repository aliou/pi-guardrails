load helper

@test ".env is blocked without a prompt" {
  echo secret > .env
  ask "cp .env copy"
  see "Accessing .env is not allowed"
  see "turn 1 done"
  events "action:blocked policy"
  [ ! -f copy ]
}
