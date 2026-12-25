#!/bin/sh
set -eu

AUTH_SECRET="${AUTH_SECRET:-}"
if [ -z "$AUTH_SECRET" ]; then
  echo "ERROR: AUTH_SECRET is required. Generate one with: openssl rand -base64 32" >&2
  exit 1
fi

if [ "$AUTH_SECRET" = "replace-with-a-long-random-string" ]; then
  echo "ERROR: AUTH_SECRET must not use the example placeholder value. Generate one with: openssl rand -base64 32" >&2
  exit 1
fi

if [ "${#AUTH_SECRET}" -lt 32 ]; then
  echo "ERROR: AUTH_SECRET must be at least 32 characters long." >&2
  exit 1
fi

mkdir -p /app/data/sqlite /app/data/prototypes /app/data/source-snapshots /app/data/uploads-temp /app/data/build-jobs /app/data/user-avatars

if [ "$(id -u)" -eq 0 ]; then
  # 宿主机挂载的 ./docker-data 可能属于 root，先修正属主再以非 root 用户运行应用。
  chown -R node:node /app/data

  su-exec node pnpm db:push

  case "$(printf '%s' "${SEED_DEMO_ON_START:-false}" | tr '[:upper:]' '[:lower:]')" in
    true|1)
      # 仅在显式开启时执行演示数据写入，避免每次重启覆盖用户已修改或删除的演示账号与原型。
      su-exec node pnpm db:seed
      ;;
  esac

  exec su-exec node "$@"
fi

pnpm db:push

case "$(printf '%s' "${SEED_DEMO_ON_START:-false}" | tr '[:upper:]' '[:lower:]')" in
  true|1)
    # 仅在显式开启时执行演示数据写入，避免每次重启覆盖用户已修改或删除的演示账号与原型。
    pnpm db:seed
    ;;
esac

exec "$@"
