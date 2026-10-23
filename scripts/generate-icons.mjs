import { readFileSync } from 'node:fs'
import sharp from 'sharp'

const mark = readFileSync('public/favicon.svg')
const maskable = readFileSync('public/icons/icon-maskable.svg')

await sharp(mark).resize(180, 180).png().toFile('public/icons/apple-touch-icon.png')
await sharp(mark).resize(192, 192).png().toFile('public/icons/icon-192.png')
await sharp(mark).resize(512, 512).png().toFile('public/icons/icon-512.png')
await sharp(maskable).resize(512, 512).png().toFile('public/icons/icon-512-maskable.png')
console.log('icons written')
