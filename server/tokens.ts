import { customAlphabet } from 'nanoid'

/**
 * A secret for a private link. Letters and numbers only, because phones often leave a
 * dash or underscore at the end of a link out of the part people tap.
 */
export const linkToken = customAlphabet('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 32)

/** For links in texts, where every character counts. */
export const SHORT_LENGTH = 11

export const INVITE_LENGTH = 16
/** For someone's own booking link. */
export const inviteToken = () => linkToken(INVITE_LENGTH)
