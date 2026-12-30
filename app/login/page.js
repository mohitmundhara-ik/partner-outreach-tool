import { allowedDomain, authMode } from '@/lib/auth';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';

export default function Login() {
  return <LoginForm mode={authMode()} clientId={process.env.GOOGLE_CLIENT_ID || ''} domain={allowedDomain()} />;
}
