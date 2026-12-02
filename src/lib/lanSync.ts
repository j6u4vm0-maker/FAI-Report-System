import os from 'node:os';

export interface LanEndpoint {
  interface: string;
  address: string;
  url: string;
}

export function getLanIpAddresses(port: string | number): LanEndpoint[] {
  const nets = os.networkInterfaces();
  const ips: LanEndpoint[] = [];
  for (const name of Object.keys(nets)) {
    const entries = nets[name];
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({
          interface: name,
          address: net.address,
          url: `https://${net.address}:${port}`,
        });
      }
    }
  }
  return ips;
}
