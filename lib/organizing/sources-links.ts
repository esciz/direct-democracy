export function publicSourceId(id: string) {
  return /^[a-zA-Z0-9_:-]{1,160}$/.test(id) &&
    !/(?:^|[-_:])(?:seed|demo|mock|sample|test|fixture|smoke)(?:[-_:]|$)/i.test(id);
}

export function publicSourceUrl(url: string | null) {
  if (!url || !url.startsWith("https://") || /[\s\\]/.test(url)) return false;
  try {
    const { hostname, username, password, port } = new URL(url);
    return !username && !password && !port && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(hostname) &&
      !/(?:^|\.)(?:localhost|internal|local|test|invalid|example|example\.(?:org|net|com))$/.test(hostname);
  } catch {
    return false;
  }
}
