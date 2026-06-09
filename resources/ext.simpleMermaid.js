( function () {
	var icons = require( './icons.json' );
	var URL = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
	var I = {
		fs: icons.cdxIconFullScreen,
		copy: icons.cdxIconCopy,
		check: icons.cdxIconCheck,
		exit: icons.cdxIconExitFullscreen,
		up: icons.cdxIconCollapse,
		down: icons.cdxIconExpand,
		left: icons.cdxIconPrevious,
		right: icons.cdxIconNext,
		reset: icons.cdxIconReload,
		plus: icons.cdxIconAdd,
		minus: icons.cdxIconSubtract
	};
	var COPY = {
		idle: { title: 'Copy', icon: I.copy },
		done: { title: 'Copied', icon: I.check }
	};
	var PAN = 80;
	var ZOOM = 0.2;
	var WHEEL = 0.0015;
	var MAX = 2;
	var loadP;
	var initTheme = null;
	var active = 0;
	var wait = [];
	var items = [];
	var obs;
	var themeObs;
	var themeTimer;
	var themeObsReady = false;
	var prefersColorMq;
	var overlay = null;
	var overlayActive = null;
	var overlayKeysBound = false;
	var pageScrollY = 0;

	function load() {
		if ( !loadP ) {
			loadP = import( URL ).then( function ( mod ) {
				var m = mod && mod.default ? mod.default : mod;

				if ( !m || typeof m.render !== 'function' ) {
					throw new Error( 'Mermaid loaded, but the module API is unavailable.' );
				}

				return m;
			} ).catch( function ( err ) {
				loadP = null;
				throw err;
			} );
		}

		return loadP;
	}

	function clamp( n, min, max ) {
		return Math.min( max, Math.max( min, n ) );
	}

	function el( tag, cls, text ) {
		var node = document.createElement( tag );

		if ( cls ) {
			node.className = cls;
		}

		if ( typeof text === 'string' ) {
			node.textContent = text;
		}

		return node;
	}

	function dir() {
		var value = document.documentElement && document.documentElement.dir;
		return value === 'rtl' || value === 'ltr' ? value : 'ltr';
	}

	function iconData( icon ) {
		var d = dir();
		var markup;
		var flip = false;

		if ( typeof icon === 'string' ) {
			return { markup: icon, flip: false };
		}

		if ( icon && typeof icon === 'object' ) {
			if ( icon.rtl && d === 'rtl' ) {
				markup = icon.rtl;
			} else if ( icon.ltr ) {
				markup = icon.ltr;
				flip = !!icon.shouldFlip && d === 'rtl';
			} else if ( typeof icon.default === 'string' ) {
				markup = icon.default;
			}
		}

		return { markup: markup || '', flip: flip };
	}

	function iconEl( icon ) {
		var data = iconData( icon );
		var svg = document.createElementNS( 'http://www.w3.org/2000/svg', 'svg' );

		svg.setAttribute( 'viewBox', '0 0 20 20' );
		svg.setAttribute( 'aria-hidden', 'true' );
		svg.setAttribute( 'focusable', 'false' );
		svg.setAttribute( 'xmlns:xlink', 'http://www.w3.org/1999/xlink' );
		svg.classList.add( 'simple-mermaid-btn__svg' );
		svg.innerHTML = data.markup;

		if ( data.flip ) {
			svg.classList.add( 'simple-mermaid-btn__svg--flip' );
		}

		return svg;
	}

	function setBtn( btn, title, icon ) {
		var wrap = el( 'span', 'simple-mermaid-btn__icon' );

		btn.title = title;
		btn.setAttribute( 'aria-label', title );
		btn.textContent = '';
		wrap.appendChild( iconEl( icon ) );
		btn.appendChild( wrap );
	}

	function btn( title, icon, cls ) {
		var node = el( 'button', 'simple-mermaid-btn simple-mermaid-btn--icon' + ( cls ? ' ' + cls : '' ) );

		node.type = 'button';
		setBtn( node, title, icon );
		return node;
	}

	function setCopy( s, cfg ) {
		s.copyBtn.classList.toggle( 'is-copied', cfg === COPY.done );
		setBtn( s.copyBtn, cfg.title, cfg.icon );
	}

	function list( $content ) {
		var root = $content && $content[ 0 ] ? $content[ 0 ] : document;

		return Array.prototype.slice.call(
			root.querySelectorAll( '.simple-mermaid[data-simple-mermaid="1"]' )
		).filter( function ( node ) {
			return !node.__simpleMermaidState;
		} );
	}

	function norm( src ) {
		return src.replace( /^(?:\r?\n)+/, '' );
	}

	function isDark() {
		var html = document.documentElement;

		if ( html.classList.contains( 'skin-theme-clientpref-night' ) ) {
			return true;
		}

		if ( html.classList.contains( 'skin-theme-clientpref-day' ) ) {
			return false;
		}

		if ( html.classList.contains( 'skin-theme-clientpref-os' ) ) {
			return !!(
				window.matchMedia &&
				window.matchMedia( '(prefers-color-scheme: dark)' ).matches
			);
		}

		return false;
	}

	function mermaidTheme() {
		return isDark() ? 'dark' : 'default';
	}

	function layout( s ) {
		var w = Math.max( 120, s.w * s.scale );
		var h = Math.max( 80, s.h * s.scale );

		s.surf.style.width = w + 'px';
		s.surf.style.height = h + 'px';
		s.surf.style.transform = 'translate(' + s.x + 'px, ' + s.y + 'px)';
		s.canvas.style.width = s.w + 'px';
		s.canvas.style.height = s.h + 'px';

		if ( s.svg ) {
			s.svg.style.width = s.w + 'px';
			s.svg.style.height = s.h + 'px';
			s.svg.style.transform = 'scale(' + s.scale + ')';
			s.svg.style.transformOrigin = 'top left';
		}
	}

	function anyOverlayOpen() {
		return items.some( function ( item ) {
			return item.overlayOpen;
		} );
	}

	function ensureOverlayShell() {
		var shell;

		if ( overlay ) {
			return overlay;
		}

		shell = el( 'div', 'simple-mermaid-overlay' );
		shell.hidden = true;
		shell.scrim = el( 'div', 'simple-mermaid-overlay__scrim' );
		shell.panel = el( 'div', 'simple-mermaid-overlay__panel' );
		shell.appendChild( shell.scrim );
		shell.appendChild( shell.panel );
		shell.scrim.addEventListener( 'click', function () {
			if ( overlayActive ) {
				closeOverlay( overlayActive );
			}
		} );
		document.body.appendChild( shell );
		overlay = shell;
		return overlay;
	}

	function hideOverlayShell() {
		if ( overlay ) {
			overlay.hidden = true;
		}
	}

	function lockPageScroll() {
		var locked = document.documentElement.classList.contains( 'simple-mermaid-overlay-open' );

		if ( !locked ) {
			pageScrollY = window.scrollY || document.documentElement.scrollTop || 0;

			if ( document.body ) {
				document.body.style.top = -pageScrollY + 'px';
			}
		}

		document.documentElement.classList.add( 'simple-mermaid-overlay-open' );

		if ( document.body ) {
			document.body.classList.add( 'simple-mermaid-overlay-open' );
		}
	}

	function unlockPageScroll() {
		if ( anyOverlayOpen() ) {
			return;
		}

		document.documentElement.classList.remove( 'simple-mermaid-overlay-open' );

		if ( document.body ) {
			document.body.classList.remove( 'simple-mermaid-overlay-open' );
			document.body.style.top = '';
		}

		window.requestAnimationFrame( function () {
			window.scrollTo( 0, pageScrollY );
		} );
	}

	function clearAnchor( s ) {
		if ( s.anchor && s.anchor.parentNode ) {
			s.anchor.parentNode.removeChild( s.anchor );
		}

		s.anchor = null;
		s.anchorParent = null;
		s.anchorNext = null;
	}

	function restoreAnchor( s ) {
		if ( s.anchor && s.anchor.parentNode ) {
			s.anchor.parentNode.insertBefore( s.root, s.anchor );
		} else if ( s.anchorParent && s.anchorParent.isConnected ) {
			if ( s.anchorNext && s.anchorNext.parentNode === s.anchorParent ) {
				s.anchorParent.insertBefore( s.root, s.anchorNext );
			} else {
				s.anchorParent.appendChild( s.root );
			}
		}

		clearAnchor( s );
	}

	function leaveOverlay( s, restoreNode ) {
		if ( !s.overlayOpen ) {
			return;
		}

		s.overlayOpen = false;
		s.root.classList.remove( 'simple-mermaid--overlay' );

		if ( restoreNode ) {
			restoreAnchor( s );
		} else {
			clearAnchor( s );
		}

		if ( overlayActive === s ) {
			overlayActive = null;
		}

		if ( !anyOverlayOpen() ) {
			hideOverlayShell();
		}
	}

	function syncOverlayUi( s ) {
		var on = s.overlayOpen;

		s.expandBtn.classList.toggle( 'is-active', on );
		s.expandBtn.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		s.actions.hidden = on;
		s.ctrls.hidden = !on;

		if ( !on ) {
			reset( s );
		}
	}

	function openOverlay( s ) {
		var shell;

		if ( s.overlayOpen || !document.body ) {
			return;
		}

		if ( overlayActive && overlayActive !== s ) {
			closeOverlay( overlayActive );
		}

		shell = ensureOverlayShell();
		s.anchorParent = s.root.parentNode;
		s.anchorNext = s.root.nextSibling;
		s.anchor = document.createComment( 'simple-mermaid-overlay-anchor' );

		if ( s.anchorParent ) {
			s.anchorParent.insertBefore( s.anchor, s.root );
		}

		shell.panel.appendChild( s.root );
		shell.hidden = false;
		s.overlayOpen = true;
		overlayActive = s;
		s.root.classList.add( 'simple-mermaid--overlay' );
		lockPageScroll();
		syncOverlayUi( s );
		s.needsCenter = true;
		centerView( s );
	}

	function closeOverlay( s ) {
		if ( !s.overlayOpen ) {
			return;
		}

		leaveOverlay( s, true );
		unlockPageScroll();
		syncOverlayUi( s );
	}

	function reset( s ) {
		s.scale = 1;
		s.x = 0;
		s.y = 0;
		layout( s );
	}

	function applyCenterView( s ) {
		var cw = s.scroll.clientWidth;
		var ch = s.scroll.clientHeight;

		if ( !cw || !ch ) {
			return false;
		}

		s.x = ( cw - s.w * s.scale ) / 2;
		s.y = ( ch - s.h * s.scale ) / 2;
		layout( s );
		s.needsCenter = false;
		return true;
	}

	function centerView( s ) {
		var attempts = 0;

		function step() {
			if ( !s.overlayOpen ) {
				return;
			}

			if ( applyCenterView( s ) || attempts >= 24 ) {
				return;
			}

			attempts++;
			window.requestAnimationFrame( step );
		}

		window.requestAnimationFrame( step );
	}

	function resetView( s ) {
		reset( s );

		if ( s.overlayOpen ) {
			centerView( s );
		}
	}

	function zoomTo( s, next, ax, ay ) {
		var prev = s.scale;
		var scale = clamp( next, 0.5, 4 );

		if ( prev === 0 ) {
			return;
		}

		s.x = ax - ( ax - s.x ) * ( scale / prev );
		s.y = ay - ( ay - s.y ) * ( scale / prev );
		s.scale = scale;
		layout( s );
	}

	function showErr( s, err ) {
		s.root.setAttribute( 'data-mermaid-state', 'error' );
		s.err.hidden = false;
		s.err.textContent = err && err.message ? err.message : 'Failed to render Mermaid diagram.';
		console.error( 'SimpleMermaid:', err );
	}

	function hideErr( s ) {
		s.err.hidden = true;
		s.err.textContent = '';
	}

	function drain() {
		var s;

		while ( active < MAX && wait.length ) {
			s = wait.shift();
			s.queued = false;

			if ( s.busy || !document.body || !document.body.contains( s.root ) ) {
				continue;
			}

			active++;
			( function ( cur ) {
				cur.busy = true;
				load()
					.then( function ( m ) {
						return renderOne( cur, m );
					} )
					.catch( function ( err ) {
						showErr( cur, err );
					} )
					.finally( function () {
						active--;
						cur.busy = false;
						if ( cur.requeue ) {
							cur.requeue = false;
							queue( cur, true );
						}
						drain();
					} );
			}( s ) );
		}
	}

	function queue( s, front ) {
		if ( s.queued ) {
			return;
		}

		if ( s.busy ) {
			s.requeue = true;
			return;
		}

		s.queued = true;
		if ( front ) {
			wait.unshift( s );
		} else {
			wait.push( s );
		}
		drain();
	}

	function near(node) {
		var rect = node.getBoundingClientRect();
		var margin = window.innerHeight || 0;

		return rect.bottom >= -margin && rect.top <= ( window.innerHeight || 0 ) + margin;
	}

	function ensureObs() {
		if ( obs || !window.IntersectionObserver ) {
			return;
		}

		obs = new IntersectionObserver( function ( entries ) {
			entries.forEach( function ( entry ) {
				var s = entry.target.__simpleMermaidState;

				if ( !entry.isIntersecting || !s ) {
					return;
				}

				obs.unobserve( entry.target );
				queue( s, false );
			} );
		}, {
			rootMargin: '100% 0px'
		} );
	}

	function pruneItems() {
		items = items.filter( function ( s ) {
			if ( document.body && document.body.contains( s.root ) ) {
				return true;
			}

			if ( s.overlayOpen ) {
				leaveOverlay( s, false );
				unlockPageScroll();
			}

			return false;
		} );
	}

	function pulseCopy( s ) {
		clearTimeout( s.copyTimer );
		setCopy( s, COPY.done );
		s.copyTimer = setTimeout( function () {
			setCopy( s, COPY.idle );
		}, 1200 );
	}

	function copyText( text ) {
		if ( navigator.clipboard && window.isSecureContext !== false ) {
			return navigator.clipboard.writeText( text );
		}

		return new Promise( function ( resolve, reject ) {
			var area = document.createElement( 'textarea' );

			area.value = text;
			area.setAttribute( 'readonly', '' );
			area.style.position = 'fixed';
			area.style.top = '-9999px';
			document.body.appendChild( area );
			area.select();

			try {
				if ( document.execCommand( 'copy' ) ) {
					resolve();
				} else {
					reject( new Error( 'Copy command failed.' ) );
				}
			} catch ( err ) {
				reject( err );
			} finally {
				document.body.removeChild( area );
			}
		} );
	}

	function renderOne( s, m ) {
		var id = 'simple-mermaid-' + Date.now() + '-' + Math.random().toString( 36 ).slice( 2 );
		var token = ++s.token;
		var theme = mermaidTheme();

		s.root.setAttribute( 'data-mermaid-state', 'loading' );
		s.theme = theme;
		hideErr( s );

		if ( initTheme !== theme ) {
			m.initialize( {
				startOnLoad: false,
				securityLevel: 'strict',
				theme: theme
			} );
			initTheme = theme;
		}

		return m.render( id, s.src ).then( function ( out ) {
			var box;

			if ( token !== s.token ) {
				return;
			}

			s.canvas.innerHTML = out.svg;
			s.svg = s.canvas.querySelector( 'svg' );

			if ( !s.svg ) {
				throw new Error( 'Mermaid returned no SVG output.' );
			}

			if ( typeof out.bindFunctions === 'function' ) {
				out.bindFunctions( s.canvas );
			}

			s.svg.style.maxWidth = 'none';
			s.svg.removeAttribute( 'width' );
			s.svg.removeAttribute( 'height' );

			if ( s.svg.viewBox && s.svg.viewBox.baseVal && s.svg.viewBox.baseVal.width ) {
				s.w = s.svg.viewBox.baseVal.width;
				s.h = s.svg.viewBox.baseVal.height;
			} else if ( s.svg.getBBox ) {
				box = s.svg.getBBox();
				s.w = box.width || 320;
				s.h = box.height || 180;
			} else {
				s.w = 320;
				s.h = 180;
			}

			layout( s );

			if ( s.overlayOpen ) {
				centerView( s );
			}

			s.root.setAttribute( 'data-mermaid-state', 'rendered' );
		} );
	}

	function pan( s, dx, dy ) {
		if ( !s.overlayOpen ) {
			return;
		}

		s.x += dx;
		s.y += dy;
		layout( s );
	}

	function copy( s ) {
		copyText( s.src )
			.then( function () {
				pulseCopy( s );
			} )
			.catch( function ( err ) {
				console.error( 'SimpleMermaid:', err );
			} );
	}

	function toggleOverlay( s ) {
		if ( s.overlayOpen ) {
			closeOverlay( s );
			return;
		}

		openOverlay( s );
	}

	function zoom( s, step ) {
		zoomTo(
			s,
			s.scale + step,
			s.scroll.clientWidth / 2,
			s.scroll.clientHeight / 2
		);
	}

	function localPoint( s, clientX, clientY ) {
		var rect = s.scroll.getBoundingClientRect();

		return {
			x: clientX - rect.left,
			y: clientY - rect.top
		};
	}

	function gestureSkip( target ) {
		return !!target.closest(
			'.simple-mermaid-btn, .simple-mermaid-controls, .simple-mermaid-actions'
		);
	}

	function ensureOverlayResizeObs( s ) {
		if ( s.overlayResizeObs || !window.ResizeObserver ) {
			return;
		}

		s.overlayResizeObs = new ResizeObserver( function () {
			if ( s.needsCenter && s.overlayOpen ) {
				applyCenterView( s );
			}
		} );
		s.overlayResizeObs.observe( s.scroll );
	}

	function bindGestures( s ) {
		var pointers = new Map();
		var drag = null;
		var pinch = null;

		function pinchMetrics() {
			var pts = Array.from( pointers.values() );

			if ( pts.length < 2 ) {
				return null;
			}

			return {
				dist: Math.hypot( pts[ 0 ].x - pts[ 1 ].x, pts[ 0 ].y - pts[ 1 ].y ),
				x: ( pts[ 0 ].x + pts[ 1 ].x ) / 2,
				y: ( pts[ 0 ].y + pts[ 1 ].y ) / 2
			};
		}

		function startDrag( id, x, y ) {
			drag = {
				id: id,
				startX: x,
				startY: y,
				originX: s.x,
				originY: s.y
			};
			s.scroll.classList.add( 'is-dragging' );
		}

		function clearDrag() {
			drag = null;
			s.scroll.classList.remove( 'is-dragging' );
		}

		function onPointerDown( e ) {
			var metrics;
			var local;

			if ( !s.overlayOpen || gestureSkip( e.target ) ) {
				return;
			}

			if ( e.pointerType === 'mouse' && e.button !== 0 ) {
				return;
			}

			pointers.set( e.pointerId, { x: e.clientX, y: e.clientY } );

			if ( pointers.size === 2 ) {
				clearDrag();
				metrics = pinchMetrics();

				if ( !metrics || metrics.dist === 0 ) {
					return;
				}

				local = localPoint( s, metrics.x, metrics.y );
				pinch = {
					dist: metrics.dist,
					scale: s.scale,
					x: local.x,
					y: local.y,
					originX: s.x,
					originY: s.y
				};
			} else if ( pointers.size === 1 ) {
				pinch = null;
				startDrag( e.pointerId, e.clientX, e.clientY );
			}

			if ( s.scroll.setPointerCapture ) {
				s.scroll.setPointerCapture( e.pointerId );
			}
		}

		function onPointerMove( e ) {
			var metrics;
			var local;
			var ratio;

			if ( !s.overlayOpen || !pointers.has( e.pointerId ) ) {
				return;
			}

			pointers.set( e.pointerId, { x: e.clientX, y: e.clientY } );

			if ( pointers.size >= 2 && pinch ) {
				e.preventDefault();
				metrics = pinchMetrics();

				if ( !metrics || metrics.dist === 0 ) {
					return;
				}

				ratio = metrics.dist / pinch.dist;
				s.scale = clamp( pinch.scale * ratio, 0.5, 4 );
				s.x = pinch.x - ( pinch.x - pinch.originX ) * ( s.scale / pinch.scale );
				s.y = pinch.y - ( pinch.y - pinch.originY ) * ( s.scale / pinch.scale );
				layout( s );
				return;
			}

			if ( pointers.size === 1 && drag && drag.id === e.pointerId ) {
				e.preventDefault();
				s.x = drag.originX + ( e.clientX - drag.startX );
				s.y = drag.originY + ( e.clientY - drag.startY );
				layout( s );
			}
		}

		function onPointerEnd( e ) {
			var id;
			var pt;

			pointers.delete( e.pointerId );

			if ( drag && drag.id === e.pointerId ) {
				clearDrag();
			}

			if ( pointers.size < 2 ) {
				pinch = null;
			}

			if ( pointers.size === 1 && s.overlayOpen ) {
				id = pointers.keys().next().value;
				pt = pointers.get( id );

				if ( pt ) {
					startDrag( id, pt.x, pt.y );
				}
			}

			if ( s.scroll.releasePointerCapture ) {
				try {
					s.scroll.releasePointerCapture( e.pointerId );
				} catch ( err ) {
					// Pointer was not captured.
				}
			}
		}

		function onWheel( e ) {
			var pt;
			var step;

			if ( !s.overlayOpen || gestureSkip( e.target ) ) {
				return;
			}

			e.preventDefault();
			pt = localPoint( s, e.clientX, e.clientY );
			step = -e.deltaY * WHEEL;
			zoomTo( s, s.scale + step, pt.x, pt.y );
		}

		s.scroll.addEventListener( 'pointerdown', onPointerDown );
		s.scroll.addEventListener( 'pointermove', onPointerMove );
		s.scroll.addEventListener( 'pointerup', onPointerEnd );
		s.scroll.addEventListener( 'pointercancel', onPointerEnd );
		s.scroll.addEventListener( 'wheel', onWheel, { passive: false } );
	}

	function syncThemeLater() {
		clearTimeout( themeTimer );
		themeTimer = setTimeout( function () {
			items.forEach( function ( s ) {
				if ( document.body && document.body.contains( s.root ) && s.theme !== mermaidTheme() ) {
					queue( s, true );
				}
			} );
		}, 50 );
	}

	function ensureThemeObs() {
		if ( themeObsReady ) {
			return;
		}

		themeObsReady = true;

		if ( window.MutationObserver && document.body ) {
			themeObs = new MutationObserver( syncThemeLater );
			themeObs.observe( document.documentElement, {
				attributes: true,
				attributeFilter: [ 'class' ]
			} );
		}

		if ( window.matchMedia ) {
			prefersColorMq = window.matchMedia( '(prefers-color-scheme: dark)' );

			if ( prefersColorMq.addEventListener ) {
				prefersColorMq.addEventListener( 'change', syncThemeLater );
			} else if ( prefersColorMq.addListener ) {
				prefersColorMq.addListener( syncThemeLater );
			}
		}
	}

	function ensureOverlayKeys() {
		if ( overlayKeysBound ) {
			return;
		}

		document.addEventListener( 'keydown', function ( e ) {
			if ( e.key === 'Escape' && overlayActive ) {
				closeOverlay( overlayActive );
			}
		} );
		overlayKeysBound = true;
	}

	function mount(node) {
		var s = {
			root: node,
			src: norm( node.textContent ),
			theme: null,
			scale: 1,
			x: 0,
			y: 0,
			w: 320,
			h: 180,
			token: 0,
			queued: false,
			busy: false,
			requeue: false,
			overlayOpen: false,
			anchorParent: null,
			anchorNext: null,
			anchor: null,
			needsCenter: false
		};
		var actions = el( 'div', 'simple-mermaid-actions' );
		var expandBtn = btn( 'Expand viewer', I.fs, 'simple-mermaid-top-btn' );
		var copyBtn = btn( COPY.idle.title, COPY.idle.icon, 'simple-mermaid-top-btn' );
		var ctrls = el( 'div', 'simple-mermaid-controls' );
		var pad = el( 'div', 'simple-mermaid-pad' );
		var zoomCol = el( 'div', 'simple-mermaid-zoom' );
		var viewport = el( 'div', 'simple-mermaid-viewport' );
		var scroll = el( 'div', 'simple-mermaid-scroll' );
		var stage = el( 'div', 'simple-mermaid-stage' );
		var surf = el( 'div', 'simple-mermaid-surface' );
		var canvas = el( 'div', 'simple-mermaid-canvas' );
		var err = el( 'div', 'simple-mermaid-error' );
		var exitBtn = btn( 'Close viewer', I.exit, 'simple-mermaid-ctl' );
		var plusBtn = btn( 'Zoom in', I.plus, 'simple-mermaid-ctl' );
		var minusBtn = btn( 'Zoom out', I.minus, 'simple-mermaid-ctl' );
		var upBtn = btn( 'Pan up', I.up, 'simple-mermaid-ctl simple-mermaid-pad__up' );
		var leftBtn = btn( 'Pan left', I.left, 'simple-mermaid-ctl simple-mermaid-pad__left' );
		var resetBtn = btn( 'Reset view', I.reset, 'simple-mermaid-ctl simple-mermaid-pad__reset' );
		var rightBtn = btn( 'Pan right', I.right, 'simple-mermaid-ctl simple-mermaid-pad__right' );
		var downBtn = btn( 'Pan down', I.down, 'simple-mermaid-ctl simple-mermaid-pad__down' );

		node.__simpleMermaidState = s;
		node.classList.remove( 'mermaid' );
		node.setAttribute( 'data-simple-mermaid-mounted', '1' );
		node.setAttribute( 'data-mermaid-state', 'idle' );
		node.textContent = '';

		ctrls.hidden = true;
		err.hidden = true;
		err.setAttribute( 'role', 'status' );
		expandBtn.setAttribute( 'aria-pressed', 'false' );

		actions.appendChild( expandBtn );
		actions.appendChild( copyBtn );
		zoomCol.appendChild( exitBtn );
		zoomCol.appendChild( plusBtn );
		zoomCol.appendChild( minusBtn );
		pad.appendChild( upBtn );
		pad.appendChild( leftBtn );
		pad.appendChild( resetBtn );
		pad.appendChild( rightBtn );
		pad.appendChild( downBtn );
		ctrls.appendChild( pad );
		ctrls.appendChild( zoomCol );

		surf.appendChild( canvas );
		stage.appendChild( surf );
		scroll.appendChild( stage );
		viewport.appendChild( actions );
		viewport.appendChild( ctrls );
		viewport.appendChild( scroll );
		node.appendChild( viewport );
		node.appendChild( err );

		expandBtn.addEventListener( 'click', function () {
			toggleOverlay( s );
		} );
		copyBtn.addEventListener( 'click', function () {
			copy( s );
		} );
		exitBtn.addEventListener( 'click', function () {
			closeOverlay( s );
		} );
		plusBtn.addEventListener( 'click', function () {
			zoom( s, ZOOM );
		} );
		minusBtn.addEventListener( 'click', function () {
			zoom( s, -ZOOM );
		} );
		upBtn.addEventListener( 'click', function () {
			pan( s, 0, PAN );
		} );
		leftBtn.addEventListener( 'click', function () {
			pan( s, PAN, 0 );
		} );
		resetBtn.addEventListener( 'click', function () {
			resetView( s );
		} );
		rightBtn.addEventListener( 'click', function () {
			pan( s, -PAN, 0 );
		} );
		downBtn.addEventListener( 'click', function () {
			pan( s, 0, -PAN );
		} );

		s.scroll = scroll;
		s.surf = surf;
		s.canvas = canvas;
		s.err = err;
		s.actions = actions;
		s.ctrls = ctrls;
		s.expandBtn = expandBtn;
		s.copyBtn = copyBtn;

		bindGestures( s );
		ensureOverlayResizeObs( s );
		layout( s );
		items.push( s );
		pruneItems();
		syncOverlayUi( s );

		if ( near( node ) || !obs ) {
			queue( s, true );
		} else {
			obs.observe( node );
		}
	}

	function render( $content ) {
		var nodes = list( $content );

		if ( !nodes.length ) {
			return;
		}

		ensureThemeObs();
		ensureOverlayKeys();
		ensureObs();
		nodes.forEach( mount );
	}

	mw.hook( 'wikipage.content' ).add( render );
}() );
