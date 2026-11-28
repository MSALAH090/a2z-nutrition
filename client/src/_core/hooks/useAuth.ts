import { startLogin } from "@/const";
import { broadcastSessionSync } from "@/lib/instantNavigation";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useMemo } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

export function useAuth(options?: UseAuthOptions) {
  // Login is started via startLogin() in the effect below, only when we actually
  // navigate — never during render. startLogin() mints a one-time nonce + writes
  // the state cookie, so calling it per render would overwrite the cookie and
  // desync it from an in-flight login's `state`.
  const { redirectOnUnauthenticated = false, redirectPath } = options ?? {};
  const utils = trpc.useUtils();

  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60 * 1000,
  });

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.me.setData(undefined, null);
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (error: unknown) {
      if (
        error instanceof TRPCClientError &&
        error.data?.code === "UNAUTHORIZED"
      ) {
        return;
      }
      throw error;
    } finally {
      // Clear Preview token + localStorage user snapshot + all user/admin React Query caches
      try {
        sessionStorage.removeItem("manus-cookie");
        localStorage.removeItem("manus-runtime-user-info");
      } catch {}
      utils.auth.me.setData(undefined, null);
      utils.cart.items.setData(undefined, []);
      utils.orders.list.setData(undefined, []);
      broadcastSessionSync("auth");
      void Promise.all([
        utils.auth.me.invalidate(),
        utils.cart.items.reset(),
        utils.orders.list.reset(),
        utils.orders.byId.reset(),
        utils.admin.orders.reset(),
        utils.admin.products.reset(),
        utils.admin.getAccounting.reset(),
        utils.admin.customers.reset(),
      ]);
    }
  }, [logoutMutation, utils]);

  useEffect(() => {
    if (meQuery.data === undefined) return;
    try {
      if (meQuery.data === null || meQuery.data.loginMethod === "guest") {
        localStorage.removeItem("manus-runtime-user-info");
      } else {
        localStorage.setItem(
          "manus-runtime-user-info",
          JSON.stringify(meQuery.data)
        );
      }
    } catch {
      // ignore storage errors
    }
  }, [meQuery.data]);

  const state = useMemo(() => {
    const rawUser = meQuery.data ?? null;
    const isGuest = Boolean(rawUser && rawUser.loginMethod === "guest");
    return {
      user: rawUser,
      loading: meQuery.isLoading || logoutMutation.isPending,
      error: meQuery.error ?? logoutMutation.error ?? null,
      isGuest,
      hasSession: Boolean(rawUser),
      isAuthenticated: Boolean(rawUser && !isGuest),
    };
  }, [
    meQuery.data,
    meQuery.error,
    meQuery.isLoading,
    logoutMutation.error,
    logoutMutation.isPending,
  ]);

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (meQuery.isLoading || logoutMutation.isPending) return;
    if (state.user) return;
    if (typeof window === "undefined") return;
    if (redirectPath && window.location.pathname === redirectPath) return;

    // Navigate at this moment only. startLogin() mints the nonce + cookie itself.
    if (redirectPath) {
      window.location.href = redirectPath;
    } else {
      startLogin();
    }
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    meQuery.isLoading,
    state.user,
  ]);

  return {
    ...state,
    refresh: () => meQuery.refetch(),
    logout,
  };
}
