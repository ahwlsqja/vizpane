import { expect, test } from 'claude-code/testing'

const FLOW = 'flowchart LR\n  A --> B'
const reply = (...parts: string[]) => parts.join('\n')
// A whole 1x1 PNG, base64.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQXvgBAAKfAbXRQot4AAAAAElFTkSuQmCC'
const MAX_PNG_BYTES = 2 * 1024 * 1024

type Seen = { lead: string[]; reads?: { path: string; as: string; length?: number }[] }

// Engine stand-ins for what the mod asks of $: the helper builds, measures and renders; the cache is
// empty. A read of bytes answers `bytes` (a whole PNG unless a test says otherwise).
function engine(on: any, seen: Seen, bytes = PNG) {
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/h' : e.name === 'LANG' ? 'ko_KR.UTF-8' : undefined }))
  on('config.list', () => ({ value: [] }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', (_: any, e: any) => {
    seen.reads?.push({ path: e.path, as: e.as, length: e.length })
    return { value: e.as === 'bytes' ? { base64: bytes } : '{}' }
  })
  on('fs.write', () => ({ value: undefined }))
  on('process.run', (_: any, e: any) => {
    const argv = e.argv as string[]
    const out = argv.includes('renderer') ? '{"ok":true,"path":"/h/viz-render"}'
      : argv.includes('--cell') ? '{"ok":true,"cellWidth":8,"cellAspect":2,"columns":120,"rows":40}'
      : argv[0] === '/h/viz-render' ? '{"ok":true,"width":400,"height":200}' : ''
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // The engine's own row for the text it is given: record it.
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    seen.lead.push(`${e.props.text}|first=${e.props.isFirstOfReply}`)
    return <Text>engine:{e.props.text}</Text>
  })
}

test('a picture is drawn where its block was, between the text around it', async ($, on) => {
  const seen = { lead: [] as string[] }
  engine(on, seen)
  const text = reply('Before the diagram.', '', '```mermaid', FLOW, '```', '', 'After the diagram.', '', '```mermaid', 'flowchart TB\n  X --> Y', '```', '', 'The end.')
  const ui = await $.ui.mount({ plugin: 'vizpane', surface: 'terminal', component: 'AssistantMessage', props: { text, isFirstOfReply: true } } as any)
  expect(seen.lead).toEqual(['Before the diagram.|first=true'])
  const lead = await ui.find({ type: 'Text', text: /engine:Before the diagram\./ })
  expect(lead).toBeTruthy()
  const after = await ui.find({ type: 'Markdown', text: /After the diagram\./ })
  expect(after).toBeTruthy()
  const end = await ui.find({ type: 'Markdown', text: /The end\./ })
  expect(end).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: 'viz-more-0' })).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: 'viz-more-1' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /도식 1/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /도식 2/ })).toBeTruthy()
  expect(await ui.find({ type: 'Markdown', text: /mermaid/ })).toBeFalsy()
  await ui.unmount()
})

test('a reply that opens with a diagram keeps its bullet on a short first row', async ($, on) => {
  const seen = { lead: [] as string[] }
  engine(on, seen)
  const text = reply('```mermaid', FLOW, '```', '', 'Then the words.')
  const ui = await $.ui.mount({ plugin: 'vizpane', surface: 'terminal', component: 'AssistantMessage', props: { text, isFirstOfReply: true } } as any)
  expect(seen.lead).toEqual(['도식 1|first=true'])
  expect(await ui.find({ type: 'Markdown', text: /Then the words\./ })).toBeTruthy()
  await ui.unmount()
})

test('a reply without a diagram is left to the engine', async ($, on) => {
  const seen = { lead: [] as string[] }
  engine(on, seen)
  const ui = await $.ui.mount({ plugin: 'vizpane', surface: 'terminal', component: 'AssistantMessage', props: { text: 'plain words', isFirstOfReply: true } } as any)
  expect(seen.lead).toEqual(['plain words|first=true'])
  expect(await ui.find({ type: 'Text', text: /engine:plain words/ })).toBeTruthy()
  expect(await ui.find({ type: 'Markdown' })).toBeFalsy()
  await ui.unmount()
})

const mountReply = ($: any, text: string) =>
  $.ui.mount({ plugin: 'vizpane', surface: 'terminal', component: 'AssistantMessage', props: { text, isFirstOfReply: true } } as any)

// Herdr, tmux and iTerm2 draw a picture only from bytes; a file name shows the alt text there.
test('a picture is handed over as PNG bytes, read once however often the reply is drawn', async ($, on) => {
  const seen: Seen = { lead: [], reads: [] }
  engine(on, seen)
  const text = reply('Bytes.', '', '```mermaid', 'flowchart LR\n  P --> Q', '```')
  for (let n = 0; n < 2; n++) {
    const ui = await mountReply($, text)
    const images = await ui.findAll({ type: 'Image' })
    expect(images).toHaveLength(1)
    expect(images[0].props.source).toEqual({ png: PNG })
    await ui.unmount()
  }
  const bytesReads = seen.reads!.filter(r => r.as === 'bytes')
  expect(bytesReads).toHaveLength(1)
  expect(bytesReads[0].length).toBe(MAX_PNG_BYTES + 1)
  expect(/^\/h\/\.local\/state\/vizpane\/inline\/cache\/.+-dark\.png$/.test(bytesReads[0].path)).toBe(true)
})

test('a picture over the 2 MiB an Image holds is named by its file', async ($, on) => {
  const seen: Seen = { lead: [], reads: [] }
  // 2,796,204 base64 characters decode to 2 MiB and one byte.
  engine(on, seen, 'A'.repeat(2796204))
  const ui = await mountReply($, reply('```mermaid', 'flowchart LR\n  Big --> Picture', '```'))
  const images = await ui.findAll({ type: 'Image' })
  expect(images).toHaveLength(1)
  const source = images[0].props.source as Record<string, unknown>
  expect(source.png).toBeUndefined()
  expect(source.format).toBe('png')
  expect(/^\/h\/\.local\/state\/vizpane\/inline\/cache\/.+-dark\.png$/.test(String(source.file))).toBe(true)
  await ui.unmount()
})
