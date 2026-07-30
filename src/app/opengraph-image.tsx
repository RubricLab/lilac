import { ImageResponse } from 'next/og'

export const alt = 'Lilac — live speech translation'
export const size = {
	height: 630,
	width: 1200,
}

export const contentType = 'image/png'

export default function Image() {
	return new ImageResponse(
		<div
			style={{
				alignItems: 'flex-start',
				background:
					'radial-gradient(circle at 75% 15%, rgba(130, 95, 145, 0.18), transparent 42%), #f7f5f8',
				color: '#19161b',
				display: 'flex',
				flexDirection: 'column',
				height: '100%',
				justifyContent: 'space-between',
				padding: '72px 82px',
				width: '100%',
			}}
		>
			<div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '0.2em' }}>LILAC</div>
			<div
				style={{
					display: 'flex',
					fontSize: 88,
					fontWeight: 500,
					letterSpacing: '-0.055em',
					lineHeight: 0.98,
					maxWidth: 850,
				}}
			>
				Speak. Lilac translates.
			</div>
		</div>,
		{ ...size },
	)
}
