export const unavailableAdminModules = [
  { path: '/admin/programs', title: 'Program Manager', description: 'Program and channel-catalog management is not connected. This screen cannot change channel listings or streaming-provider content.' },
  { path: '/admin/crm/contacts', title: 'Contacts', description: 'A separate contact directory is not available. Saved streaming-customer contact details remain in the Customer Workspace.' },
  { path: '/admin/crm/companies', title: 'Companies', description: 'A company directory is not available. This screen does not contain a verified company list or editing workflow.' },
  { path: '/admin/crm/deals', title: 'Deals', description: 'Sales-pipeline management is not available. This screen does not provide verified deals, pipeline totals or editing controls.' },
  { path: '/admin/crm/activities', title: 'Activities', description: 'A separate general-activity workspace is not available. Existing customer history and follow-ups remain in the Customer Workspace.' },
] as const;

export function unavailableAdminModule(pathname: string) {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '');
  return unavailableAdminModules.find(module => module.path === normalized);
}

export const adminShortcuts = [
  { path: '/admin/customers', label: 'Customers' },
  { path: '/admin/tickets', label: 'Tickets' },
  { path: '/admin/analytics', label: 'Analytics' },
  { path: '/admin/slider', label: 'Slider' },
  { path: '/admin/demo-reel', label: 'Demo Reel' },
] as const;
