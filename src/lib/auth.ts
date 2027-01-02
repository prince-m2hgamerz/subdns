import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GitHubProvider from "next-auth/providers/github";
import GoogleProvider from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import { supabase } from "./supabase";
import { getCached, invalidateCache } from "./redis";
import { notify } from "./notifications";
import { isDisposableEmail } from "./disposable-email";

export const authOptions: NextAuthOptions = {
  secret:
    process.env.NEXTAUTH_SECRET ||
    (process.env.NODE_ENV !== "production"
      ? "subdns-local-dev-secret-change-in-prod"
      : undefined),
  session: { strategy: "jwt" },
  pages: {
    signIn: "/auth/login",
    verifyRequest: "/auth/verify",
    newUser: "/dashboard",
  },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        phone: { label: "Phone", type: "text" },
      },
      async authorize(credentials) {
        if (credentials?.phone) {
          const verified = await getCached<{ userId: string; role?: string }>(
            `verified_phone:${credentials.phone}`
          );
          if (!verified) {
            throw new Error("Phone not verified");
          }
          await invalidateCache(`verified_phone:${credentials.phone}`);

          const { data: user } = await supabase
            .from("users")
            .select("*")
            .eq("id", verified.userId)
            .maybeSingle();

          if (!user) {
            throw new Error("User not found");
          }
          if (user.is_banned) {
            throw new Error("Account suspended");
          }
          return {
            id: user.id,
            email: user.email,
            name: user.name,
            image: user.image,
            role: user.role,
            phone: user.phone,
          };
        }

        if (!credentials?.email || !credentials?.password) {
          throw new Error("Email and password required");
        }

        const { data: user } = await supabase
          .from("users")
          .select("*")
          .eq("email", credentials.email)
          .maybeSingle();

        if (!user) {
          throw new Error("Invalid credentials");
        }

        if (!user.password) {
          throw new Error("Invalid credentials");
        }

        if (user.is_banned) {
          throw new Error("Account suspended");
        }

        const isValid = await bcrypt.compare(credentials.password, user.password);
        if (!isValid) {
          throw new Error("Invalid credentials");
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          role: user.role,
          phone: user.phone,
        };
      },
    }),
    GitHubProvider({
      clientId:
        (process.env.NODE_ENV === "production"
          ? process.env.GITHUB_ID_PROD
          : process.env.GITHUB_ID_DEV) ||
        process.env.GITHUB_ID_PROD ||
        "",
      clientSecret:
        (process.env.NODE_ENV === "production"
          ? process.env.GITHUB_SECRET_PROD
          : process.env.GITHUB_SECRET_DEV) ||
        process.env.GITHUB_SECRET_PROD ||
        "",
    }),
    GoogleProvider({
      clientId: process.env.GOOGLE_ID || "",
      clientSecret: process.env.GOOGLE_SECRET || "",
    }),
  ],
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "credentials") {
        if (user?.id) {
          try {
            await notify(user.id, "user_login", {
              provider: "credentials",
              email: user.email || "",
            });
          } catch {
            // Never block sign-in if notifications fail
          }
        }
        return true;
      }

      if (!user.email || isDisposableEmail(user.email)) return false;

      const { data: existing } = await supabase
        .from("users")
        .select("id, is_banned")
        .eq("email", user.email)
        .maybeSingle();

      if (existing?.is_banned) return false;

      let userId = existing?.id;

      if (!userId) {
        const { data: created, error } = await supabase
          .from("users")
          .insert({
            email: user.email,
            name: user.name || user.email.split("@")[0],
            image: user.image,
            password: "",
          })
          .select("id")
          .single();
        if (error || !created) {
          console.error("Failed to create OAuth user:", error);
          return false;
        }
        userId = created.id;
        try {
          await notify(userId, "onboarding", {
            name: user.name || user.email.split("@")[0],
          });
        } catch {
          // Never block sign-in if notifications fail
        }
      }

      if (userId) {
        try {
          await notify(userId, "user_login", {
            provider: account?.provider || "oauth",
            email: user.email,
          });
        } catch {
          // Never block sign-in if notifications fail
        }
      }

      return true;
    },
    async jwt({ token, user, account }) {
      if (user) {
        if (account?.provider === "credentials") {
          token.id = user.id;
          token.role = user.role;
          token.phone = user.phone;
        } else if (user.email) {
          const { data: dbUser } = await supabase
            .from("users")
            .select("*")
            .eq("email", user.email)
            .maybeSingle();
          if (dbUser) {
            token.id = dbUser.id;
            token.role = dbUser.role;
          }
        }
      }
      if (token.id) {
        try {
          const { data: dbUser } = await supabase
            .from("users")
            .select("role, is_banned, plan, phone, email, name")
            .eq("id", token.id as string)
            .single();
          if (!dbUser || dbUser.is_banned) {
            return {};
          }
          token.role = dbUser.role;
          token.plan = dbUser.plan;
          token.phone = dbUser.phone;
          token.email = dbUser.email;
          token.name = dbUser.name;
        } catch {
          // Keep existing token claims if database lookup fails transiently
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        const sessionUser = session.user as {
          id?: string;
          role?: string;
          plan?: string;
          phone?: string | null;
        };
        sessionUser.id = token.id as string;
        sessionUser.role = token.role as string | undefined;
        sessionUser.plan = token.plan as string | undefined;
        sessionUser.phone = token.phone as string | null | undefined;
      }
      return session;
    },
  },
};
