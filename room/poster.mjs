// Puts another picture in the poster's frame:
//
//   npm run poster -- path/to/picture.jpg
//
// Crops it to a one-sheet's 27 by 40 around the middle and writes ../frontend/src/room/poster.avif.
// Nothing else needs to be rebuilt.
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const picture = process.argv[2]
if (!picture) throw new Error('Which picture? npm run poster -- path/to/picture.jpg')

const target = fileURLToPath(new URL('../frontend/src/room/poster.avif', import.meta.url))
await sharp(path.resolve(process.env.INIT_CWD ?? '.', picture))
  .rotate() // the way up that the camera noted
  .flatten({ background: 'white' })
  .resize(675, 1000, { fit: 'cover' })
  .avif({ quality: 58, chromaSubsampling: '4:4:4', effort: 7 })
  .toFile(target)
console.log(`${target}: ${(await stat(target)).size.toLocaleString('en')} bytes`)
