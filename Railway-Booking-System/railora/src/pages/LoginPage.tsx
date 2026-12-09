import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Train } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/features/auth/AuthContext';
import { AuthApiError } from '@/features/auth/api';
import { getSafeRedirectPath } from '@/features/auth/redirect';
import { ROUTES } from '@/lib/constants';
import { Container } from '@/components/layout/Container';

interface LoginFields {
  username: string;
  password: string;
}

export default function LoginPage() {
  const { state: authState, login } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const submitting = useRef(false);
  const [fields, setFields] = useState<LoginFields>({ username: '', password: '' });
  const [errors, setErrors] = useState<Partial<LoginFields>>({});
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const locationState = location.state as {
    registered?: boolean;
    from?: string;
    redirect?: string;
    notice?: string;
  } | null;
  const registered = locationState?.registered;
  const sessionNotice =
    locationState?.notice ||
    (authState.status === 'unauthenticated' ? authState.notice : undefined);

  const redirectParam = searchParams.get('redirect') || locationState?.redirect || locationState?.from;
  const safeRedirect = getSafeRedirectPath(redirectParam, ROUTES.HOME);
  const safeLinkRedirect = getSafeRedirectPath(redirectParam, '');

  function validate(): Partial<LoginFields> {
    const nextErrors: Partial<LoginFields> = {};
    if (!fields.username.trim()) nextErrors.username = 'Enter your username or email address.';
    if (!fields.password.trim()) nextErrors.password = 'Enter your password.';
    return nextErrors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    submitting.current = true;
    setIsSubmitting(true);
    try {
      await login({ username: fields.username.trim(), password: fields.password });
      navigate(safeRedirect, { replace: true });
    } catch (error) {
      setFormError(
        error instanceof AuthApiError
          ? error.message
          : 'Unable to sign in right now. Please try again.',
      );
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  function updateField(field: keyof LoginFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError('');
  }

  return (
    <section className="bg-surface-base py-12 sm:py-16">
      <Container className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="hidden lg:block">
          <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-card bg-brand-navy text-white shadow-e1">
            <Train size={23} aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cobalt-600">
            Welcome back
          </p>
          <h2 className="mt-3 max-w-lg font-serif text-4xl leading-tight text-ink-primary">
            Your next journey starts here.
          </h2>
          <p className="mt-4 max-w-md text-base leading-relaxed text-ink-muted">
            Sign in to continue with Railora and keep your railway journeys in one place.
          </p>
        </div>

        <Card className="w-full shadow-e2">
          <CardHeader className="border-b-0 px-6 pb-0 pt-7 sm:px-8 sm:pt-8">
            <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-lg bg-cobalt-50 text-cobalt-600 lg:hidden">
              <Train size={20} aria-hidden="true" />
            </div>
            <CardTitle as="h1" className="font-serif text-3xl">Sign in to Railora</CardTitle>
            <CardDescription className="mt-2 text-sm">
              Use your username or email address to access your account.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6 pb-7 pt-6 sm:px-8 sm:pb-8">
            {registered && (
              <p
                role="status"
                className="mb-5 rounded-lg border border-status-success-border bg-status-success-bg px-3.5 py-3 text-sm text-status-success-text"
              >
                Your account is ready. Sign in to continue.
              </p>
            )}
            {!registered && sessionNotice && !formError && (
              <p
                role="status"
                className="mb-5 rounded-lg border border-status-warning-border bg-status-warning-bg px-3.5 py-3 text-sm text-status-warning-text"
              >
                {sessionNotice}
              </p>
            )}
            {formError && (
              <p
                role="alert"
                className="mb-5 rounded-lg border border-status-danger-border bg-status-danger-bg px-3.5 py-3 text-sm text-status-danger-text"
              >
                {formError}
              </p>
            )}

            <form onSubmit={handleSubmit} noValidate aria-label="Sign in form">
              <div className="space-y-5">
                <Input
                  label="Username or email"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  required
                  value={fields.username}
                  error={errors.username}
                  onChange={(event) => updateField('username', event.target.value)}
                />
                <div className="relative">
                  <Input
                    label="Password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={fields.password}
                    error={errors.password}
                    onChange={(event) => updateField('password', event.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-[34px] rounded p-1 text-ink-muted hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500"
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
                <Button type="submit" variant="accent" size="lg" fullWidth isLoading={isSubmitting}>
                  {isSubmitting ? 'Signing in…' : 'Sign in'}
                  {!isSubmitting && <ArrowRight size={17} aria-hidden="true" />}
                </Button>
              </div>
            </form>

            <p className="mt-6 text-center text-sm text-ink-muted">
              New to Railora?{' '}
              <Link
                to={`${ROUTES.REGISTER}${safeLinkRedirect ? `?redirect=${encodeURIComponent(safeLinkRedirect)}` : ''}`}
                className="font-semibold text-cobalt-600 underline-offset-4 hover:underline focus-visible:rounded-sm"
              >
                Create an account
              </Link>
            </p>
          </CardContent>
        </Card>
      </Container>
    </section>
  );
}
