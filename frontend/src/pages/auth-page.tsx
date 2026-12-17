import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/app/auth";
import { Button } from "@/components/ui/button";

type LoginForm = { identifier: string; password: string; remember: boolean };
const rememberedIdentifierKey = "lotaya-remembered-identifier";

export function AuthPage() {
  const { t } = useTranslation();
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const rememberedIdentifier = localStorage.getItem(rememberedIdentifierKey) ?? "";
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, formState: { isSubmitting, errors } } = useForm<LoginForm>({
    defaultValues: { identifier: rememberedIdentifier, password: "", remember: Boolean(rememberedIdentifier) },
  });

  if (loading) return <main className="grid min-h-svh place-items-center bg-[var(--color-canvas)] text-sm text-[var(--color-text-secondary)]" aria-live="polite">{t("loading")}</main>;
  if (user?.role === "RIDER") return <Navigate to="/rider-app" replace />;
  if (user) return <Navigate to="/" replace />;

  return <main className="grid min-h-svh bg-[var(--color-canvas)] text-[var(--color-text-primary)] md:grid-cols-[0.92fr_1.08fr] lg:grid-cols-2">
    <section aria-labelledby="login-brand-title" className="relative hidden min-h-full overflow-hidden bg-[var(--color-brand-subtle)] px-8 py-8 dark:bg-[var(--color-surface-raised)] md:flex md:flex-col md:justify-center md:px-8 lg:px-14 xl:px-20">
      <div aria-hidden="true" className="pointer-events-none absolute -left-36 -top-32 size-[27rem] rounded-full bg-[var(--color-accent-lavender-subtle)]/80 blur-2xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-44 -right-24 size-[30rem] rounded-full bg-white/70 blur-3xl dark:bg-[var(--color-accent-lavender-subtle)]/20" />
      <div className="relative mx-auto flex w-full max-w-[650px] flex-col justify-center motion-safe:animate-[lotaya-login-enter_var(--motion-duration-enter)_var(--motion-easing-standard)_both]">
        <img src="/brand/lotaya-lockup-blue.png" alt="LOTAYA" className="mb-8 h-9 w-auto self-start object-contain dark:hidden" />
        <img src="/brand/lotaya-lockup-white.png" alt="LOTAYA" className="mb-8 hidden h-9 w-auto self-start object-contain dark:block" />
        <div className="max-w-lg">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[var(--color-brand-strong)]">{t("loginBrandEyebrow")}</p>
          <h1 id="login-brand-title" className="font-display text-3xl font-bold leading-tight tracking-tight text-[var(--color-text-primary)] lg:text-4xl xl:text-[2.75rem]">{t("loginBrandTitle")}</h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-[var(--color-text-secondary)] lg:text-base">{t("loginBrandDescription")}</p>
        </div>
        <img src="/brand/login-logistics.webp" alt={t("loginIllustrationAlt")} className="mx-auto mt-7 w-full max-w-[540px] select-none object-contain md:max-h-[34vh] lg:mt-9 lg:max-h-[42vh] xl:max-h-[46vh] dark:rounded-2xl dark:shadow-xl" />
        <p className="mt-3 text-xs font-medium text-[var(--color-text-muted)]">{t("loginBrandFooter")}</p>
      </div>
    </section>

    <section className="flex min-h-svh items-center justify-center px-5 py-7 sm:px-8 md:px-7 lg:px-12 xl:px-16">
      <div className="w-full max-w-[420px] motion-safe:animate-[lotaya-login-enter_var(--motion-duration-enter)_var(--motion-easing-standard)_both]">
        <div className="mb-8 flex items-center gap-3 md:hidden">
          <img src="/brand/lotaya-symbol-blue.png" alt="" className="size-10 object-contain dark:hidden" />
          <img src="/brand/lotaya-symbol-dark.png" alt="" className="hidden size-10 object-contain dark:block" />
          <span className="font-display text-xl font-bold tracking-wide">LOTAYA</span>
        </div>
        <div className="rounded-[var(--radius-extra-large)] border border-[var(--color-border)]/75 bg-[var(--color-surface)] p-6 shadow-[var(--shadow-card)] sm:p-8 lg:border-transparent lg:bg-transparent lg:p-0 lg:shadow-none">
          <header>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--color-brand-strong)] md:hidden">{t("loginBrandEyebrow")}</p>
            <h2 className="font-display text-2xl font-bold tracking-tight sm:text-[28px]">{t("login")}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">{t("loginDescription")}</p>
          </header>

          <form noValidate onSubmit={handleSubmit(async values => {
            setError("");
            try {
              const loggedIn = await login(values.identifier, values.password, values.remember);
              if (values.remember) localStorage.setItem(rememberedIdentifierKey, values.identifier);
              else localStorage.removeItem(rememberedIdentifierKey);
              navigate(loggedIn.role === "RIDER" ? "/rider-app" : "/");
            } catch { setError(t("invalid")); }
          })} className="mt-7">
            {error && <p role="alert" className="mb-5 flex items-start gap-2 rounded-[var(--radius-medium)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-subtle)] px-3.5 py-3 text-sm text-[var(--color-danger)]">{error}</p>}

            <div>
              <label htmlFor="login-identifier" className="block text-sm font-semibold text-[var(--color-text-primary)]">{t("identifier")}</label>
              <input
                id="login-identifier"
                {...register("identifier", { required: true })}
                autoComplete="username"
                aria-invalid={!!errors.identifier}
                aria-describedby={errors.identifier ? "login-identifier-error" : undefined}
                className="form-control mt-2 h-12 w-full rounded-[var(--radius-large)] px-3.5 text-sm"
              />
              {errors.identifier && <p id="login-identifier-error" className="mt-1.5 text-xs text-[var(--color-danger)]">{t("required")}</p>}
            </div>

            <div className="mt-5">
              <label htmlFor="login-password" className="block text-sm font-semibold text-[var(--color-text-primary)]">{t("password")}</label>
              <span className="relative mt-2 block">
                <input
                  id="login-password"
                  {...register("password", { required: true })}
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? "login-password-error" : undefined}
                  className="form-control h-12 w-full rounded-[var(--radius-large)] px-3.5 pr-12 text-sm"
                />
                <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={t(showPassword ? "hidePassword" : "showPassword")} aria-pressed={showPassword} className="absolute inset-y-1 right-1 grid size-10 place-items-center rounded-[var(--radius-medium)] text-[var(--color-text-muted)] transition-colors duration-[var(--motion-duration-standard)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus)]">
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </span>
              {errors.password && <p id="login-password-error" className="mt-1.5 text-xs text-[var(--color-danger)]">{t("required")}</p>}
            </div>

            <label className="mt-5 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--color-text-secondary)]">
              <input type="checkbox" {...register("remember")} className="form-check size-[18px]" />
              {t("rememberMe")}
            </label>

            <Button type="submit" variant="primary" size="large" disabled={isSubmitting} aria-busy={isSubmitting} className="mt-4 w-full shadow-sm shadow-sky-900/15">
              {isSubmitting && <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current/35 border-t-current motion-reduce:animate-none" />}
              {isSubmitting ? t("loading") : t("signIn")}
            </Button>
          </form>
        </div>
        <p className="mt-5 text-center text-xs text-[var(--color-text-muted)]">{t("loginSupportNote")}</p>
      </div>
    </section>
  </main>;
}
