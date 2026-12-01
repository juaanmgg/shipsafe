/**
 * A host on the developer's own machine: localhost, 127.x, 0.0.0.0, ::1, host.docker.internal,
 * *.local / *.test / *.localhost, or a single-label name such as "db" or "postgres" (a container
 * on the same machine, e.g. a docker-compose service).
 */
export function isLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    /^(?:localhost|0\.0\.0\.0|::1|host\.docker\.internal)$/.test(h) ||
    /^127\./.test(h) ||
    /\.(?:local|test|localhost)$/.test(h) ||
    /^[a-z0-9_-]+$/.test(h)
  );
}
