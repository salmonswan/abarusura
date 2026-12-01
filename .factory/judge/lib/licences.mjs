// Licence policy (design section 15, decision 5).

export const POLICY = {
	allowed: ["MIT", "MIT-0", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Zlib", "Unlicense", "CC0-1.0", "BlueOak-1.0.0", "Python-2.0", "PSF-2.0", "CC-BY-4.0", "BSD-3-Clause-Clear", "WTFPL"],
	care: ["MPL-2.0", "EPL-2.0", "LGPL-2.1", "LGPL-2.1-only", "LGPL-2.1-or-later", "LGPL-3.0", "LGPL-3.0-only", "LGPL-3.0-or-later"],
	refused: ["AGPL-1.0", "AGPL-3.0", "AGPL-3.0-only", "AGPL-3.0-or-later", "SSPL-1.0", "Commons-Clause", "CC-BY-NC-4.0", "CC-BY-NC-SA-4.0", "CC-BY-NC-ND-4.0"],
	// Everything else (GPL, BSL/BUSL, unknown, none) needs a person.
};

/** The allowlist handed to osv-scanner, so it reports only packages outside it. */
export const osvAllowlist = () => [...POLICY.allowed, ...POLICY.care].join(",");

function classifyOne(id) {
	const x = String(id).trim();
	if (POLICY.allowed.includes(x)) return "allowed";
	if (POLICY.care.includes(x)) return "care";
	if (POLICY.refused.includes(x) || /\bNC\b|non-?commercial/i.test(x)) return "refused";
	return "person";
}

/**
 * Classify a package's licence list. An SPDX "A OR B" choice takes the best option;
 * several licences that all apply ("A AND B") take the worst.
 */
export function classify(licences) {
	if (!licences?.length) return "person";
	const order = { allowed: 0, care: 1, person: 2, refused: 3 };
	const classes = licences.map((l) => {
		const s = String(l);
		if (/\s+OR\s+/i.test(s)) return s.split(/\s+OR\s+/i).map((p) => classifyOne(p.replace(/[()]/g, ""))).sort((a, b) => order[a] - order[b])[0];
		if (/\s+AND\s+/i.test(s)) return s.split(/\s+AND\s+/i).map((p) => classifyOne(p.replace(/[()]/g, ""))).sort((a, b) => order[b] - order[a])[0];
		if (s === "UNKNOWN" || s === "NOASSERTION" || s === "non-standard") return "person";
		return classifyOne(s);
	});
	return classes.sort((a, b) => order[b] - order[a])[0];
}
