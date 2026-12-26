import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const extContent =
  'subjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n'

type CertPaths = {
  caKey: string
  caCert: string
  serverKey: string
  serverCsr: string
  serverCert: string
  extFile: string
}

export type LocalStackCerts = {
  caPath: string
  caPem: string
  certPath: string
  keyPath: string
}

function openssl(args: readonly string[]): void {
  execFileSync('/usr/bin/openssl', [...args], { stdio: 'ignore' })
}

function certPaths(dir: string): CertPaths {
  return {
    caKey: join(dir, 'ca.key'),
    caCert: join(dir, 'ca.crt'),
    serverKey: join(dir, 'server.key'),
    serverCsr: join(dir, 'server.csr'),
    serverCert: join(dir, 'server.crt'),
    extFile: join(dir, 'server.ext'),
  }
}

function createCa(paths: CertPaths): void {
  openssl([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    paths.caKey,
    '-out',
    paths.caCert,
    '-days',
    '2',
    '-subj',
    '/CN=QA-CY Local Synthetic CA',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
  ])
}

async function createServerCert(paths: CertPaths): Promise<void> {
  openssl([
    'req',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    paths.serverKey,
    '-out',
    paths.serverCsr,
    '-subj',
    '/CN=127.0.0.1',
  ])
  await writeFile(paths.extFile, extContent, 'utf8')
  openssl([
    'x509',
    '-req',
    '-in',
    paths.serverCsr,
    '-CA',
    paths.caCert,
    '-CAkey',
    paths.caKey,
    '-CAserial',
    paths.caCert + '.srl',
    '-CAcreateserial',
    '-out',
    paths.serverCert,
    '-days',
    '2',
    '-extfile',
    paths.extFile,
  ])
}

export async function ensureLocalStackCerts(dir: string): Promise<LocalStackCerts> {
  await mkdir(dir, { recursive: true })
  const paths = certPaths(dir)
  const complete = existsSync(paths.caCert) && existsSync(paths.serverCert) && existsSync(paths.serverKey)
  if (!complete) {
    createCa(paths)
    await createServerCert(paths)
  }
  return {
    caPath: paths.caCert,
    caPem: readFileSync(paths.caCert, 'utf8'),
    certPath: paths.serverCert,
    keyPath: paths.serverKey,
  }
}
