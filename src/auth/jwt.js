import jwt from 'jsonwebtoken'
import { nanoid } from 'nanoid'

const ALGORITHM = 'HS256'

export function sign(payload, ttlSeconds, secret) {
  const jti = nanoid()
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds
  const token = jwt.sign({ ...payload, jti }, secret, {
    algorithm: ALGORITHM,
    expiresIn: ttlSeconds,
  })
  return { token, jti, exp }
}

export function verify(token, secret) {
  return jwt.verify(token, secret, { algorithms: [ALGORITHM] })
}
