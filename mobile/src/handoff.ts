const photos = new Map<string, string>();
let handed = 0;

export function handOffPhoto(uri: string) {
  handed += 1;
  const token = `${Date.now()}-${handed}`;
  photos.set(token, uri);
  return token;
}

export function handedOffPhoto(token: string | undefined) {
  return token ? photos.get(token) : undefined;
}
