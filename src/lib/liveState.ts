let connected = false

export function isLiveConnected() {
  return connected
}

export function setLiveConnected(next: boolean) {
  connected = next
}
