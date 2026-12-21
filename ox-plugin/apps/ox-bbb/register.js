/*
 * BigBlueButton video calls for OX App Suite 7.10.6 calendar.
 *
 * Editor:
 *   - While BigBlueButton is the only conference option, the "Conference" dropdown is replaced
 *     by a checkbox "Add BigBlueButton video call".
 *   - If Zoom/Jitsi are enabled too, BigBlueButton appears as an entry in OX's dropdown
 *     (extension point io.ox/calendar/conference-solutions).
 *   - The room is stored like OX's Jitsi integration (conferences[0], X-OX-TYPE "bbb") and the
 *     guest link is added to the description, so external invitees get it in the invitation.
 *
 * Appointment view:
 *   - OX's generic "Join" link is replaced, for BigBlueButton appointments only, by two buttons in
 *     OX's own round-button style. The organizer gets "Start as host" (the join service checks with
 *     OX that the user organizes the appointment, then joins them as moderator); everyone else gets
 *     "Join" (the guest page). Both get "Copy guest link".
 */
define('ox-bbb/register', [
    'io.ox/core/extensions',
    'io.ox/core/yell'
], function (ext, yell) {
    'use strict';

    // Where the join service is mounted on this OX domain (see README).
    var JOIN_BASE = window.location.origin + '/meet';
    var TYPE = 'bbb';
    var LABEL = 'BigBlueButton';

    var T = /^de/.test(ox.language || '') ? {
        checkbox: 'BigBlueButton-Videokonferenz hinzufügen',
        startHost: 'Als Host starten',
        join: 'Teilnehmen',
        copyGuest: 'Gastlink kopieren',
        copyLink: 'Link kopieren',
        useLocation: 'Als Ort verwenden',
        copied: 'Gastlink kopiert.',
        copyFailed: 'Der Link konnte nicht kopiert werden.',
        startFailed: 'Die Videokonferenz konnte nicht gestartet werden.',
        hostTitle: 'Videokonferenz starten und als Moderator*in beitreten'
    } : {
        checkbox: 'Add BigBlueButton video call',
        startHost: 'Start as host',
        join: 'Join',
        copyGuest: 'Copy guest link',
        copyLink: 'Copy link',
        useLocation: 'Use as location',
        copied: 'Guest link copied.',
        copyFailed: 'Could not copy the link.',
        startFailed: 'Could not start the video call.',
        hostTitle: 'Start the video call and join as moderator'
    };

    $('<style id="ox-bbb-style">').text([
        '.action-button-rounded.ox-bbb-actions { display: flex; flex-wrap: wrap; gap: 12px 32px;',
        '  margin-bottom: 20px; }',
        '.action-button-rounded.ox-bbb-actions > button.btn-link { margin: 0; }',
        '.ox-bbb-details { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px;',
        '  margin: -4px 0 12px 0; padding-left: 28px; }',
        '.ox-bbb-details a.ox-bbb-url { min-width: 0; overflow: hidden; text-overflow: ellipsis;',
        '  white-space: nowrap; max-width: 100%; }',
        '.ox-bbb-details .btn-link { padding: 0; }'
    ].join('\n')).appendTo('head');

    // --- appointment data --------------------------------------------------------------------

    function newRoomId() {
        var bytes = new Uint8Array(15);
        window.crypto.getRandomValues(bytes);
        return 'bbb-' + Array.prototype.map.call(bytes, function (b) {
            return ('0' + b.toString(16)).slice(-2);
        }).join('');
    }

    function getBbb(conferences) {
        var c = (conferences || [])[0];
        var p = c && c.extendedParameters;
        return p && p['X-OX-TYPE'] === TYPE && p['X-OX-ID'] ? { id: p['X-OX-ID'], uri: c.uri } : null;
    }

    // Text added to the description, readable for German and English invitees.
    function descriptionBlock(url) {
        return 'Videokonferenz / Video call: ' + url;
    }
    // Format used by plugin versions < 0.3.
    function legacyBlock(url) {
        return '-- Video call (BigBlueButton) --\nJoin the video call: ' + url + '\n';
    }

    function addToDescription(model, url) {
        var desc = model.get('description') || '';
        if (desc.indexOf(url) >= 0) return;
        model.set('description', (desc ? desc.replace(/\s*$/, '') + '\n\n' : '') + descriptionBlock(url));
    }

    function removeFromDescription(model, url) {
        var desc = model.get('description') || '';
        [legacyBlock(url), descriptionBlock(url)].forEach(function (block) {
            desc = desc.replace(block, '');
        });
        model.set('description', desc.replace(/\s*$/, ''));
    }

    function addBbb(model) {
        var existing = getBbb(model.get('conferences'));
        if (existing) return existing;
        var id = newRoomId();
        var conf = { id: id, uri: JOIN_BASE + '/j/' + id };
        model.set('conferences', [{
            uri: conf.uri,
            feature: 'VIDEO',
            label: LABEL,
            extendedParameters: { 'X-OX-TYPE': TYPE, 'X-OX-ID': id, 'X-OX-OWNER': ox.user_id }
        }]);
        addToDescription(model, conf.uri);
        return conf;
    }

    function removeBbb(model) {
        var conf = getBbb(model.get('conferences'));
        if (!conf) return;
        model.set('conferences', []);
        removeFromDescription(model, conf.uri);
        if ((model.get('location') || '').indexOf(conf.uri) >= 0) model.set('location', '');
    }

    function copyLink(url) {
        navigator.clipboard.writeText(url).then(
            function () { yell('success', T.copied); },
            function () { yell('error', T.copyFailed); });
    }

    // Link + small actions shown under the checkbox / dropdown in the editor.
    function renderEditorDetails(model, conf) {
        return $('<div class="ox-bbb-details">').append(
            $('<a class="ox-bbb-url" target="_blank" rel="noopener">').attr('href', conf.uri).text(conf.uri),
            $('<button type="button" class="btn btn-link">').text(T.copyLink)
                .on('click', function () { copyLink(conf.uri); }),
            $('<button type="button" class="btn btn-link">').text(T.useLocation)
                .on('click', function () { model.set('location', conf.uri); })
        );
    }

    // --- editor: dropdown entry (used when other conference types exist) ----------------------

    ext.point('io.ox/calendar/conference-solutions').extend({
        id: TYPE,
        index: 400,
        value: TYPE,
        label: LABEL,
        render: function (view) {
            var model = view.appointment;
            var conf = addBbb(model);
            // Switching the dropdown away clears `conferences`; take the description text out too.
            model.off('change:conferences', null, 'ox-bbb');
            model.on('change:conferences', function () {
                if (getBbb(model.get('conferences'))) return;
                removeFromDescription(model, conf.uri);
                model.off('change:conferences', null, 'ox-bbb');
            }, 'ox-bbb');
            this.append(renderEditorDetails(model, conf).css('padding-left', 0));
        }
    });

    // --- editor: checkbox instead of the dropdown while BigBlueButton is the only option ------

    function onlyBbb() {
        return ext.point('io.ox/calendar/conference-solutions').list().every(function (e) {
            return e.id === 'none' || e.id === TYPE;
        });
    }

    function drawCheckbox(model) {
        var id = _.uniqueId('ox-bbb-');
        var $details = $('<div>');
        var $input = $('<input type="checkbox" class="sr-only">').attr({ id: id, name: 'ox-bbb' })
            .prop('checked', !!getBbb(model.get('conferences')));

        function update() {
            var conf = getBbb(model.get('conferences'));
            $details.empty();
            if (conf) $details.append(renderEditorDetails(model, conf));
        }

        $input.on('change', function () {
            if (this.checked) addBbb(model); else removeBbb(model);
            update();
        });

        $(this).append($('<div class="col-xs-12">').append(
            $('<div class="checkbox custom small">').append(
                $('<label>').attr('for', id).append($input, $('<i class="toggle" aria-hidden="true">'), $.txt(T.checkbox))
            ),
            $details
        ));
        update();
    }

    // replace() also applies if OX registers the "conference" section after this plugin loads.
    ext.point('io.ox/calendar/edit/section').replace('conference', function (original) {
        return {
            draw: function (baton) {
                if (!onlyBbb()) return original.draw.apply(this, arguments);
                drawCheckbox.call(this, baton.model);
            }
        };
    });

    // --- appointment view: host + guest-link buttons instead of OX's generic join link --------

    function startAsHost(conf, event) {
        // Open the window now, inside the click, so popup blockers allow it.
        var win = window.open('about:blank', '_blank');
        $.ajax({
            url: JOIN_BASE + '/api/host',
            type: 'POST',
            contentType: 'application/json',
            dataType: 'json',
            data: JSON.stringify({
                session: ox.session,
                id: conf.id,
                eventId: event.id,
                folder: event.folder,
                recurrenceId: event.recurrenceId || ''
            })
        }).then(function (res) {
            if (win) win.location = res.url; else window.location = res.url;
        }, function (xhr) {
            if (win) win.close();
            yell('error', (xhr.responseJSON && xhr.responseJSON.error) || T.startFailed);
        });
    }

    function roundButton(icon, label, onClick) {
        // Same markup as OX's join button; the .fa icon gets OX's round style and hover state.
        return $('<button type="button" class="btn btn-link">').append(
            $('<i class="fa" aria-hidden="true">').addClass(icon),
            $('<span>').text(label)
        ).on('click', onClick);
    }

    ext.point('io.ox/calendar/detail').replace('join', function (original) {
        return {
            draw: function (baton) {
                var conf = getBbb(baton.data && baton.data.conferences);
                if (!conf) return original.draw.apply(this, arguments);
                // Only the organizer (or someone acting on their behalf) may host; the join service
                // checks the same flags with OX, this just picks the right button.
                var flags = baton.data.flags || [];
                var isOrganizer = flags.indexOf('organizer') >= 0 || flags.indexOf('organizer_on_behalf') >= 0;
                var main = isOrganizer
                    ? roundButton('fa-video-camera', T.startHost, function () {
                        startAsHost(conf, baton.data);
                    }).attr('title', T.hostTitle)
                    : roundButton('fa-video-camera', T.join, function () {
                        window.open(conf.uri, '_blank', 'noopener');
                    });
                $(this).append($('<div class="action-button-rounded horizontal ox-bbb-actions">').append(
                    main,
                    roundButton('fa-link', T.copyGuest, function () { copyLink(conf.uri); })
                ));
                // Like OX's own join button: hide the inline action links in the detail view.
                baton.disable('io.ox/calendar/detail', 'actions');
            }
        };
    });
});
