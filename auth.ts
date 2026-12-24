import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { PrismaAdapter } from '@auth/prisma-adapter';

import { appConfig } from '@/lib/config';
import { prisma } from '@/lib/prisma';
import { normalizeUserRole } from '@/lib/domain/roles';
import { resolveTrustHost, syncJwtTokenWithUser } from '@/lib/server/auth-config';
import { authenticateUser, loginSchema } from '@/lib/server/auth-service';

export const { auth, handlers, signIn, signOut, unstable_update } = NextAuth({
  adapter: PrismaAdapter(prisma as never),
  secret: appConfig.authSecret,
  trustHost: resolveTrustHost(),
  session: { strategy: 'jwt' },
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) {
          return null;
        }

        const user = await authenticateUser(parsed.data.email, parsed.data.password);
        if (!user) {
          return null;
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          role: normalizeUserRole(user.role),
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.name = user.name;
        token.email = user.email;
        token.picture = user.image;
        token.role = normalizeUserRole(user.role);
        return token;
      }

      // 含 trigger === 'update' 在内的所有后续校验都以数据库记录为准，防止失效会话被写回或沿用旧角色。
      return syncJwtTokenWithUser(token, (userId) =>
        prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
            role: true,
          },
        }),
      );
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? '';
        session.user.name = typeof token.name === 'string' ? token.name : undefined;
        session.user.email = typeof token.email === 'string' ? token.email : '';
        session.user.image = typeof token.picture === 'string' ? token.picture : null;
        session.user.role = normalizeUserRole(typeof token.role === 'string' ? token.role : undefined);
      }

      return session;
    },
  },
});
