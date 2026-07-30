import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

import './styles.css'

export const metadata: Metadata = {
	appleWebApp: {
		capable: true,
		statusBarStyle: 'black-translucent',
		title: 'Lilac',
	},
	applicationName: 'Lilac',
	description: 'Live speech translation, without the noise.',
	icons: {
		apple: [
			{ media: '(prefers-color-scheme: light)', sizes: '180x180', url: '/apple-icon.png' },
			{ media: '(prefers-color-scheme: dark)', sizes: '180x180', url: '/apple-icon-dark.png' },
		],
	},
	manifest: '/manifest.webmanifest',
	metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
	title: {
		default: 'Lilac',
		template: '%s · Lilac',
	},
}

export const viewport: Viewport = {
	initialScale: 1,
	maximumScale: 1,
	minimumScale: 1,
	themeColor: [
		{ color: '#f7f5f8', media: '(prefers-color-scheme: light)' },
		{ color: '#131115', media: '(prefers-color-scheme: dark)' },
	],
	userScalable: false,
	viewportFit: 'cover',
}

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<body>{children}</body>
		</html>
	)
}
