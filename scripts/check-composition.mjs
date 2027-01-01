/**
 * Validate the effective patch seam without booting a full Harness process.
 *
 * HARNESS_DIR points at a Harness checkout. EXTRA_PATCHES is an optional
 * path-delimited list of additional bundle/profile patches to check for row
 * collisions (use PATH_DELIMITER=';' on Windows). This catches the common
 * failure mode where two UI bundles insert a second reverse proxy provider
 * under a different layer.
 */
/*
 * SPDX-FileCopyrightText: 2026 JUANWANG-BUAA
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: MIT AND Apache-2.0
 * Modified by Tianyu (Sky) Lu in 2026: expect the plugin's row under the id remote-proxy
 */
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(new URL('..', import.meta.url).pathname)
const harnessDir = process.env.HARNESS_DIR
const delimiter = process.env.PATH_DELIMITER ?? (process.platform === 'win32' ? ';' : ':')
const extra = (process.env.EXTRA_PATCHES ?? '').split(delimiter).filter(Boolean)
const pluginPatch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')

function rows(text) {
  return [...text.matchAll(/^(\s*)- id:\s*([^\s#]+)/gm)].map(match => ({
    indent: match[1].length,
    id: match[2].replace(/^['"]|['"]$/g, ''),
  }))
}

function assertUnique(label, list) {
  const duplicates = [...new Set(list.filter((id, index) => list.indexOf(id) !== index))]
  if (duplicates.length > 0) throw new Error(`${label} contains duplicate row ids: ${duplicates.join(', ')}`)
}

function applyPatchIds(current, patch, label) {
  const currentSet = new Set(current)
  const patchRows = rows(patch)
  assertUnique(`${label} patch`, patchRows.map(row => row.id))
  for (const row of patchRows.filter(item => item.indent === 0)) {
    if (!currentSet.has(row.id)) throw new Error(`${label} targets missing row "${row.id}"`)
  }
  for (const row of patchRows.filter(item => item.indent > 0)) {
    if (currentSet.has(row.id)) throw new Error(`${label} inserts duplicate row "${row.id}"`)
    currentSet.add(row.id)
  }
  return [...currentSet]
}

const pluginRows = rows(pluginPatch)
assertUnique('dsh-remote-proxy', pluginRows.map(row => row.id))
if (!/^- id: connection\n\s{2}config:\n\s{4}trustedHosts: !!js .*DSH_REMOTE_PROXY_USE_NATIVE_PICKER/m.test(pluginPatch)) {
  throw new Error('connection.trustedHosts must keep the in-app directory picker unless DSH_REMOTE_PROXY_USE_NATIVE_PICKER is 1')
}
if (!pluginRows.some(item => item.id === 'remote-proxy' && item.indent > 0)) {
  throw new Error('missing remote-proxy insert')
}

let baseIds
if (harnessDir !== undefined) {
  const webPatch = await readFile(join(resolve(harnessDir), 'packages/bundle/web-app/cordis.patch.yml'), 'utf8')
  baseIds = rows(webPatch).map(row => row.id)
  assertUnique('Harness web-app', baseIds)
} else {
  // A small fixture keeps local validation useful without a sibling checkout.
  baseIds = ['connection']
}
let finalIds = applyPatchIds(baseIds, pluginPatch, 'dsh-remote-proxy')
for (const path of extra) {
  finalIds = applyPatchIds(finalIds, await readFile(resolve(path), 'utf8'), path)
}

console.log(`composition check passed: ${finalIds.length} unique rows; the in-app directory picker is conditional`)
