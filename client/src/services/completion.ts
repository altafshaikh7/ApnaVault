export function progress(items: {status:string}[]) {
  const count = (s: string) => items.filter((i) => i.status === s).length;
  const total = items.length - count('Not applicable');
  const soon = count('Expiring soon'),
    done = count('Uploaded') + soon;
  return {
    total,
    done,
    soon,
    missing: count('Missing'),
    expired: count('Expired'),
    percent: total ? Math.round((done * 100) / total) : null,
  };
}
