// What an SSH connection (remote-link.js) is doing, or why it failed, in words.
import { t } from '#lib/i18n.svelte.js';
import type { RemoteServer } from './remote.svelte.js';

export function sshStatus(ssh: NonNullable<RemoteServer['ssh']>) {
	const texts: Record<string, () => string> = {
		connecting: t.ssh_connecting,
		installing: t.ssh_installing,
		starting: t.ssh_starting,
		pairing: t.ssh_pairing,
		'error-nossh': t.ssh_error_nossh,
		'error-root': t.ssh_error_root,
		'error-hostkey-unknown': t.ssh_error_hostkey_unknown,
		'error-hostkey-changed': t.ssh_error_hostkey_changed,
		'error-auth': t.ssh_error_auth,
		'error-unreachable': t.ssh_error_unreachable,
		'error-closed': t.ssh_error_closed,
		'error-forward': t.ssh_error_forward,
		'error-server-stopped': t.ssh_error_server_stopped,
		'error-ssh': t.ssh_error_ssh,
		'error-nolinux': t.ssh_error_nolinux,
		'error-missing-tools': t.ssh_error_missing_tools,
		'error-no-node': t.ssh_error_no_node,
		'error-install-failed': t.ssh_error_install_failed,
		'error-start-failed': t.ssh_error_start_failed,
		'error-pair-failed': t.ssh_error_pair_failed,
		'error-no-ui': t.ssh_error_no_ui,
		'error-other-user': t.ssh_error_other_user,
		'error-too-old': t.ssh_error_too_old,
		'error-system-unreadable': t.ssh_error_system_unreadable,
		'error-failed': t.ssh_error_failed
	};
	return (ssh.state === 'error' ? texts[`error-${ssh.error}`] || t.ssh_error_failed : texts[ssh.state])?.() ?? '';
}
