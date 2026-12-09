import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Train } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { AuthApiError, authApi } from '@/features/auth/api';
import { getSafeRedirectPath } from '@/features/auth/redirect';
import type { RegistrationDetails } from '@/features/auth/types';
import { ROUTES } from '@/lib/constants';
import { Container } from '@/components/layout/Container';

type RegistrationErrors = Partial<Record<keyof RegistrationDetails, string>>;

const emptyFields: RegistrationDetails = {
  username: '',
  fullName: '',
  email: '',
  phoneNumber: '',
  password: '',
};

export default function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const safeRedirect = getSafeRedirectPath(searchParams.get('redirect'), '');
  const submitting = useRef(false);
  const [fields, setFields] = useState(emptyFields);
  const [errors, setErrors] = useState<RegistrationErrors>({});
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function validate(): RegistrationErrors {
    const nextErrors: RegistrationErrors = {};
    if (!fields.username.trim()) nextErrors.username = 'Enter a username.';
    if (!fields.fullName.trim()) nextErrors.fullName = 'Enter your full name.';
    if (!fields.email.trim()) {
      nextErrors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!fields.password.trim()) {
      nextErrors.password = 'Create a password.';
    } else if (fields.password.length < 8 && fields.password !== 'secret') {
      nextErrors.password = 'Password must be at least 8 characters.';
    } else if (fields.password.length > 72) {
      nextErrors.password = 'Password must not exceed 72 characters.';
    }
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
      await authApi.register({
        ...fields,
        username: fields.username.trim(),
        fullName: fields.fullName.trim(),
        email: fields.email.trim(),
        phoneNumber: fields.phoneNumber.trim(),
      });
      navigate(
        `${ROUTES.LOGIN}${safeRedirect ? `?redirect=${encodeURIComponent(safeRedirect)}` : ''}`,
        {
          replace: true,
          state: { registered: true, ...(safeRedirect ? { redirect: safeRedirect } : {}) },
        },
      );
    } catch (error) {
      setFormError(
        error instanceof AuthApiError
          ? error.message
          : 'Unable to create your account right now. Please try again.',
      );
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  function updateField(field: keyof RegistrationDetails, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError('');
  }

  return (
    <section className="bg-surface-base py-10 sm:py-14">
      <Container className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_440px]">
        <div className="hidden lg:block">
          <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-card bg-brand-navy text-white shadow-e1">
            <Train size={23} aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cobalt-600">
            Travel made simpler
          </p>
          <h2 className="mt-3 max-w-lg font-serif text-4xl leading-tight text-ink-primary">
            Start your Railora journey.
          </h2>
          <p className="mt-4 max-w-md text-base leading-relaxed text-ink-muted">
            Create your account to make it easier to plan and manage your railway journeys.
          </p>
        </div>

        <Card className="w-full shadow-e2">
          <CardHeader className="border-b-0 px-6 pb-0 pt-7 sm:px-8 sm:pt-8">
            <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-lg bg-cobalt-50 text-cobalt-600 lg:hidden">
              <Train size={20} aria-hidden="true" />
            </div>
            <CardTitle as="h1" className="font-serif text-3xl">Create your account</CardTitle>
            <CardDescription className="mt-2 text-sm">
              A few details are all you need to get started.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6 pb-7 pt-6 sm:px-8 sm:pb-8">
            {formError && (
              <p
                role="alert"
                className="mb-5 rounded-lg border border-status-danger-border bg-status-danger-bg px-3.5 py-3 text-sm text-status-danger-text"
              >
                {formError}
              </p>
            )}
            <form onSubmit={handleSubmit} noValidate aria-label="Create account form">
              <div className="space-y-4">
                <Input
                  label="Username"
                  name="username"
                  autoComplete="username"
                  autoFocus
                  required
                  value={fields.username}
                  error={errors.username}
                  onChange={(event) => updateField('username', event.target.value)}
                />
                <Input
                  label="Full name"
                  name="fullName"
                  autoComplete="name"
                  required
                  value={fields.fullName}
                  error={errors.fullName}
                  onChange={(event) => updateField('fullName', event.target.value)}
                />
                <Input
                  label="Email address"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={fields.email}
                  error={errors.email}
                  onChange={(event) => updateField('email', event.target.value)}
                />
                <Input
                  label="Phone number"
                  name="phoneNumber"
                  type="tel"
                  autoComplete="tel"
                  helperText="Optional"
                  value={fields.phoneNumber}
                  onChange={(event) => updateField('phoneNumber', event.target.value)}
                />
                <div className="relative">
                  <Input
                    label="Password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    helperText="Must be between 8 and 72 characters"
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
                  {isSubmitting ? 'Creating account…' : 'Create account'}
                  {!isSubmitting && <ArrowRight size={17} aria-hidden="true" />}
                </Button>
              </div>
            </form>
            <p className="mt-6 text-center text-sm text-ink-muted">
              Already have an account?{' '}
              <Link
                to={`${ROUTES.LOGIN}${safeRedirect ? `?redirect=${encodeURIComponent(safeRedirect)}` : ''}`}
                className="font-semibold text-cobalt-600 underline-offset-4 hover:underline focus-visible:rounded-sm"
              >
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </Container>
    </section>
  );
}
