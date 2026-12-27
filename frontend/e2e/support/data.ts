import type { AdminIdentity } from '@/api/admin'
import type { GuestEntry } from '@/api/guestbook'
import type { SiteStats } from '@/api/stats'
import type { ClusterSnapshot, TelemetryResponse } from '@/api/telemetry'
import type { SiteContent } from '@/content/types'

// What the stubbed backend serves by default. The values are deliberately
// distinctive, so a test that finds one on screen knows where it came from.

export const stats: SiteStats = { visits: 48213, uniques: 9176 }

export const guestLog: GuestEntry[] = [
  {
    id: 7,
    name: 'Samwise',
    message: 'po-tay-toes',
    country: 'NZ',
    created_at: Date.UTC(2026, 0, 2),
  },
]

export const admin: AdminIdentity = { email: 'admin@example.test' }

const GIB = 1024 ** 3

export const cluster: ClusterSnapshot = {
  cluster_id: 'test-shire',
  role: 'primary',
  stale: false,
  updated_at: Date.UTC(2026, 0, 2),
  cluster: {
    k8s_version: 'v9.8.7',
    talos_version: 'v6.5.4',
    uptime_seconds: 12 * 86400 + 3 * 3600,
    nodes_ready: 2,
    nodes_total: 2,
    load_1: 0.42,
    load_5: 0.36,
    load_15: 0.3,
  },
  resources: {
    cpu_used_cores: 4,
    cpu_total_cores: 16,
    mem_used_bytes: 24 * GIB,
    mem_total_bytes: 64 * GIB,
  },
  workloads: { pods_running: 111, pods_total: 113, namespaces: 17 },
  nodes: [
    { name: 'node-frodo', cpu_pct: 21, mem_pct: 34, ready: true },
    { name: 'node-pippin', cpu_pct: 29, mem_pct: 41, ready: true },
  ],
  services: ['mailhog', 'palantir'],
}

export const telemetry: TelemetryResponse = {
  generated_at: cluster.updated_at,
  clusters: [cluster],
  fleet: { clusters_total: 1, clusters_online: 1, nodes: 2, pods: 111 },
}

export const content: SiteContent = {
  about: {
    heading: 'About',
    avatar: '/about/avatar.png',
    avatarAlt: 'Portrait',
    // Long enough that the pane has to scroll at the default viewport.
    body: [
      '# Stubbed about page',
      ...Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of the test page.`),
      'The very last line.',
    ].join('\n\n'),
  },
  contacts: [
    {
      type: 'github',
      url: 'https://github.com/test-owner',
      description: 'Opens in a new tab.',
      click: true,
      newTab: true,
      copy: false,
    },
    {
      type: 'discord',
      url: 'test.handle',
      description: 'Copies the handle.',
      click: false,
      newTab: false,
      copy: true,
    },
  ],
  portfolio: [
    {
      type: 'github',
      name: 'Test Project One',
      url: 'github.com/test-owner/one',
      icon: '',
      company: '',
      description: 'A linked project.',
    },
    {
      type: 'Work Project',
      name: 'Test Project Two',
      url: '',
      icon: '',
      company: 'Test Company',
      description: 'An unlinked project.',
    },
  ],
}

/** A one-page PDF whose whole page is filled with solid red. */
export const resumePdf = buildPdf('1 0 0 rg 0 0 200 260 re f')

function buildPdf(drawing: string): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 260] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, 'latin1')
}
