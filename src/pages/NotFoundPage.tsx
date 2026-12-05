import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ui';
import { IconWarn } from '../components/Icons';

export default function NotFoundPage() {
  return <div className="page"><EmptyState icon={<IconWarn />} title="Page not found" action={<Link className="btn btn-primary" to="/live">Go to LIVE</Link>}>This screen does not exist in Henry&apos;s Car Telemetry.</EmptyState></div>;
}
