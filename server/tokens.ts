import { customAlphabet } from 'nanoid'

/**
 * A secret for a private link. Letters and numbers only, because phones often leave a
 * dash or underscore at the end of a link out of the part people tap.
 */
export const linkToken = customAlphabet('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 32)

export const INVITE_LENGTH = 16
/** For the link in a text to a list. Shorter, because every character counts there, but still far too many to guess. */
export const inviteToken = () => linkToken(INVITE_LENGTH)
