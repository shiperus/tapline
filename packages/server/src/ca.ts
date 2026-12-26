import { generateCACertificate } from 'mockttp';
import fs from 'node:fs/promises';
import path from 'node:path'

export interface CA {
    key: string;
    cert: string
}

export async function loadOrCreateCA(dir: string): Promise<CA>{
    const keyPath = path.join(dir, 'ca.key')
    const cerPath = path.join(dir, 'ca.pem')

    try{
        const [key, cert] = await Promise.all([
            fs.readFile(keyPath, 'utf-8'),
            fs.readFile(cerPath, 'utf-8')
        ])
        return {key, cert}
    } catch {
        await fs.mkdir(dir, {recursive: true, mode: 0o700})
        const ca = await generateCACertificate({ subject:{commonName: 'Violet Tap CA', organizationName: 'Violet Tap'} });
        await fs.writeFile(keyPath, ca.key, {mode: 0o600})
        await fs.writeFile(cerPath, ca.cert)
        return ca
    }
}
