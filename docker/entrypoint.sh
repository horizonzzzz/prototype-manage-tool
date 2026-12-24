#!/bin/sh
set -eu

mkdir -p /app/data/sqlite /app/data/prototypes /app/data/source-snapshots /app/data/uploads-temp /app/data/build-jobs /app/data/user-avatars

pnpm db:push

case "$(printf '%s' "${SEED_DEMO_ON_START:-false}" | tr '[:upper:]' '[:lower:]')" in
  true|1)
    # 仅在显式开启时执行演示数据写入，避免每次重启覆盖用户已修改或删除的演示账号与原型。
    pnpm db:seed
    ;;
esac

exec "$@"
