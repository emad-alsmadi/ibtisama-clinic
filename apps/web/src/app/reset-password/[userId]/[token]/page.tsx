// Reset links sent before the token change carried userId/token in the path. Those tokens can no
// longer be valid (only hashes of new tokens are stored), so the page explains how to get a new link.
import { ExpiredResetLink } from '@/components/auth/ExpiredResetLink';

export default function LegacyResetPasswordPage() {
  return <ExpiredResetLink />;
}
