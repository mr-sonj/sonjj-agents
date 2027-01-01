let active = false

/**
 * Runs `send` so that the message it sends does not count as the user's reply: approving a plan or
 * retrying leaves a run of an automation a run. The way from the button to the send is synchronous,
 * so this needs no argument through every component in between.
 */
export function sendWithoutReplying(send: () => void): void {
  sendAs(true, send)
}

/** The opposite, inside `sendWithoutReplying`: words of the user's own turned out to go with the message. */
export function sendAsReply(send: () => void): void {
  sendAs(false, send)
}

function sendAs(withoutReplying: boolean, send: () => void): void {
  const before = active
  active = withoutReplying
  try {
    send()
  } finally {
    active = before
  }
}

/** To be read where the message is sent, before the first await. */
export function isSendingWithoutReplying(): boolean {
  return active
}
