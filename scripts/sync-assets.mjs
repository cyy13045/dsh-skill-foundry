import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AUTHORING_GUIDE_EN, AUTHORING_GUIDE_ZH, SKILL_TEMPLATE } from '../src/host/template.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
await mkdir(path.join(root, 'templates', 'skill-template'), { recursive: true })
await mkdir(path.join(root, 'docs'), { recursive: true })
await writeFile(path.join(root, 'templates', 'skill-template', 'SKILL.md'), SKILL_TEMPLATE, 'utf8')
await writeFile(path.join(root, 'docs', 'authoring-guide.en.md'), AUTHORING_GUIDE_EN + '\n', 'utf8')
await writeFile(path.join(root, 'docs', 'authoring-guide.zh.md'), AUTHORING_GUIDE_ZH + '\n', 'utf8')
console.log('Synced template and authoring guides.')
