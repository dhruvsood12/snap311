const given = new Set<string>();

export function plusOned(reportId: string) {
  return given.has(reportId);
}

export function rememberPlusOne(reportId: string) {
  given.add(reportId);
}
