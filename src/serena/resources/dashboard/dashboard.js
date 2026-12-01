class LogMessage {
    constructor(message, toolNames) {
        message = this.escapeHtml(message);
        const logLevel = this.determineLogLevel(message);
        const highlightedMessage = this.highlightToolNames(message, toolNames);
        this.$elem = $('<div>').addClass('log-' + logLevel).html(highlightedMessage + '\n');
    }

    determineLogLevel(message) {
        if (message.startsWith('DEBUG')) {
            return 'debug';
        } else if (message.startsWith('INFO')) {
            return 'info';
        } else if (message.startsWith('WARNING')) {
            return 'warning';
        } else if (message.startsWith('ERROR')) {
            return 'error';
        } else {
            return 'default';
        }
    }

    highlightToolNames(message, toolNames) {
        let highlightedMessage = message;
        toolNames.forEach(function (toolName) {
            const regex = new RegExp('\\b' + toolName + '\\b', 'gi');
            highlightedMessage = highlightedMessage.replace(regex, '<span class="tool-name">' + toolName + '</span>');
        });
        return highlightedMessage;
    }

    escapeHtml(convertString) {
        if (typeof convertString !== 'string') return convertString;

        const patterns = {
            '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', '\'': '&#x27;', '`': '&#x60;'
        };

        return convertString.replace(/[<>&"'`]/g, match => patterns[match]);
    }
}

function updateThemeAwareImage($img, theme = null) {
    if (!theme) {
        const isDarkMode = $('html').attr('data-theme') === 'dark';
        theme = isDarkMode ? 'dark' : 'light';
    }
    const newSrc = $img.data('src-' + theme);
    if (newSrc) {
        $img.attr('src', newSrc);
    }
}

/**
 * Manages banner loading, display, and navigation inside the Intro tab.
 */
class BannerRotation {
    constructor() {
        this.automaticRotationEnabled = false;

        this.platinumIndex = 0;
        this.goldIndex = 0;
        this.platinumTimer = null;
        this.goldTimer = null;
        this.platinumInterval = 15000;
        this.goldInterval = 15000;
        this.isTestEnv = false;

        this.init();
    }

    init() {
        const self = this;
        this.loadBanners(function () {
            self.randomizeInitialBanner('platinum');
            self.randomizeInitialBanner('gold');

            if (self.automaticRotationEnabled) {
                self.startPlatinumRotation();
                self.startGoldRotation();
                $('.banner-arrow').hide();
            } else {
                self.hideArrowsIfSingle();
                self.bindArrowButtons();
            }
        });
    }

    loadBanners(onSuccess) {
        const baseUrl = this.isTestEnv ? 'http://localhost:8090/oraios-software/serena-banners' : 'https://oraios-software.de/serena-banners';
        $.ajax({
            url: baseUrl + '/manifest.php',
            type: 'GET',
            success: async function (response) {
                async function fillBanners($container, banners, className) {
                    const slides = await Promise.all(banners.map(async function (banner, index) {
                        let $content;
                        if (banner.html) {
                            if (className !== 'gold-banner') {
                                console.error('HTML banners are only supported for gold banners:', banner.html);
                                return null;
                            }
                            try {
                                const html = await $.ajax({url: banner.html, dataType: 'html'});
                                $content = $('<div class="banner-html"></div>').html(html);
                            } catch (error) {
                                console.error('Error loading HTML banner:', banner.html, error);
                                return null;
                            }
                        } else {
                            $content = $('<img class="banner-image">').attr({src: banner.image, alt: banner.alt});
                            if (banner.image_dark) {
                                $content.addClass('theme-aware-img');
                                $content.attr('data-src-dark', banner.image_dark);
                                $content.attr('data-src-light', banner.image);
                                updateThemeAwareImage($content);
                            }
                        }

                        const $anchor = $('<a target="_blank" rel="noopener noreferrer"></a>').attr('href', banner.link);
                        $anchor.append($content);
                        const $banner = $('<div></div>').addClass(className + '-slide').attr('data-banner', index + 1);
                        $banner.append($anchor);
                        if (banner.border) {
                            $content.addClass('banner-border');
                        }
                        return $banner;
                    }));
                    slides.forEach(function ($banner) {
                        if ($banner) $container.append($banner);
                    });
                }

                await Promise.all([
                    fillBanners($('#gold-banners'), response.gold, 'gold-banner'),
                    fillBanners($('#platinum-banners'), response.platinum, 'platinum-banner')
                ]);
                onSuccess();
            },
            error: function (xhr, status, error) {
                console.error('Error loading banners:', error);
            }
        });
    }

    startPlatinumRotation() {
        const self = this;
        this.platinumTimer = setInterval(() => {
            self.rotatePlatinum('next');
        }, this.platinumInterval);
    }

    randomizeInitialBanner(type) {
        const slideClass = type === 'platinum' ? '.platinum-banner-slide' : '.gold-banner-slide';
        const $slides = $(slideClass);
        const total = $slides.length;

        if (total === 0) return;

        const randomIndex = Math.floor(Math.random() * total);
        if (type === 'platinum') {
            this.platinumIndex = randomIndex;
        } else {
            this.goldIndex = randomIndex;
        }
        $slides.removeClass('active');
        $slides.eq(randomIndex).addClass('active');
    }

    startGoldRotation() {
        const self = this;
        this.goldTimer = setInterval(() => {
            self.rotateGold('next');
        }, this.goldInterval);
    }

    hideArrowsIfSingle() {
        if ($('.platinum-banner-slide').length <= 1) {
            $('#platinum-banners .banner-arrow').hide();
        }
        if ($('.gold-banner-slide').length <= 1) {
            $('#gold-banners .banner-arrow').hide();
        }
    }

    bindArrowButtons() {
        const self = this;
        $('.banner-arrow').on('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            const target = $(this).data('target');
            const direction = $(this).hasClass('banner-arrow-right') ? 'next' : 'prev';
            if (target === 'platinum') {
                self.rotatePlatinum(direction);
            } else {
                self.rotateGold(direction);
            }
        });
    }

    rotatePlatinum(direction) {
        const $slides = $('.platinum-banner-slide');
        const total = $slides.length;
        if (total === 0) return;

        $slides.eq(this.platinumIndex).removeClass('active');
        this.platinumIndex = direction === 'next'
            ? (this.platinumIndex + 1) % total
            : (this.platinumIndex - 1 + total) % total;
        $slides.eq(this.platinumIndex).addClass('active');

        if (this.automaticRotationEnabled) {
            clearInterval(this.platinumTimer);
            this.startPlatinumRotation();
        }
    }

    rotateGold(direction) {
        const $groups = $('.gold-banner-slide');
        const total = $groups.length;
        if (total === 0) return;

        $groups.eq(this.goldIndex).removeClass('active');
        this.goldIndex = direction === 'next'
            ? (this.goldIndex + 1) % total
            : (this.goldIndex - 1 + total) % total;
        $groups.eq(this.goldIndex).addClass('active');

        if (this.automaticRotationEnabled) {
            clearInterval(this.goldTimer);
            this.startGoldRotation();
        }
    }
}

// A formatted tooltip kept within the viewport and available to keyboard users.
class DashboardTooltip {
    #anchor;
    #tooltip;
    #events = new AbortController();

    constructor(anchor, tooltip) {
        this.#anchor = anchor;
        this.#tooltip = tooltip;
        const options = {signal: this.#events.signal};
        const wrapper = anchor.parentElement;
        wrapper.addEventListener('mouseenter', () => this.#show(), options);
        wrapper.addEventListener('mouseleave', () => {
            if (!wrapper.contains(document.activeElement)) this.#hide();
        }, options);
        anchor.addEventListener('focus', () => this.#show(), options);
        anchor.addEventListener('blur', () => this.#hide(), options);
        anchor.addEventListener('keydown', event => {
            if (event.key === 'Escape') this.#hide();
        }, options);
        const reposition = () => {
            if (!this.#tooltip.hidden) this.#show();
        };
        window.addEventListener('resize', reposition, options);
        document.addEventListener('scroll', reposition, {...options, capture: true});
    }

    #show() {
        this.#tooltip.hidden = false;
        const anchor = this.#anchor.getBoundingClientRect();
        const tooltip = this.#tooltip.getBoundingClientRect();
        const left = Math.max(12, Math.min(anchor.left, window.innerWidth - tooltip.width - 12));
        const top = anchor.bottom + tooltip.height + 12 <= window.innerHeight
            ? anchor.bottom : Math.max(12, anchor.top - tooltip.height);
        this.#tooltip.style.left = `${left}px`;
        this.#tooltip.style.top = `${top}px`;
    }

    #hide() {
        this.#tooltip.hidden = true;
    }

    destroy() {
        this.#hide();
        this.#events.abort();
    }
}

class Dashboard {
    constructor() {
        const self = this;

        // Multi-instance / Single-window Hub state
        this.clientId = (window.crypto && window.crypto.randomUUID)
            ? window.crypto.randomUUID()
            : ('client-' + Math.random().toString(36).slice(2) + '-' + Date.now());
        this.hubMode = 'standalone';
        this.instances = [];
        this.selectedTab = null; // numeric port or 'intro'
        this.userExplicitlySelectedIntro = false;
        this.activeTabGeneration = 0;
        this.lastHandledFocusSeq = 0;
        this.projectTabState = {};
        this.unreadNewsCount = 0;
        this.webDashboardOpenOnLaunch = undefined;
        this.globalOverviewData = null;
        this.waitingForInstancesPoll = false;
        this.instancesPollInterval = null;
        this.newsLoadedOnce = false;

        // Active project page state
        this.currentPage = 'overview';
        this.configData = null;
        this.lastConfigDataJson = null;
        this.jetbrainsMode = false;
        this.activeProjectName = null;
        this.projectTrustTooltip = null;
        this.languageToRemove = null;
        this.currentMemoryName = null;
        this.originalMemoryContent = null;
        this.memoryContentDirty = false;
        this.memoryToDelete = null;
        this.isAddingLanguage = false;
        this.waitingForConfigPollingResult = false;
        this.waitingForExecutionsPollingResult = false;
        this.originalSerenaConfigContent = null;
        this.serenaConfigContentDirty = false;

        // Execution tracking
        this.cancelledExecutions = [];
        this.executionToCancel = null;

        // Tool names and stats
        this.toolNames = [];
        this.currentMaxIdx = -1;
        this.pollInterval = null;
        this.configPollInterval = null;
        this.executionsPollInterval = null;

        // jQuery elements
        this.$projectTabsList = $('#project-tabs-list');
        this.$idleAgentsGroup = $('#idle-agents-group');
        this.$idleAgentsBtn = $('#idle-agents-btn');
        this.$idleAgentsCount = $('#idle-agents-count');
        this.$idleAgentsPopover = $('#idle-agents-popover');
        this.$idleAgentsList = $('#idle-agents-list');
        this.$idleAgentsShutdownAllBtn = $('#idle-agents-shutdown-all-btn');
        this.$tabDivider = $('#tab-divider');
        this.$tabIntro = $('#tab-intro');
        this.lastIdleAgentsSignature = null;
        this.$introUnreadDot = $('#intro-unread-dot');
        this.$workspaceProject = $('#workspace-project');
        this.$workspaceIntro = $('#workspace-intro');
        this.$projectHeaderName = $('#project-header-name');
        this.$projectHeaderTrust = $('#project-header-trust');
        this.$projectHeaderPath = $('#project-header-path');
        this.$projectStatusPill = $('#project-status-pill');
        this.$projectShutdownBtn = $('#project-shutdown-btn');
        this.$introVersionDisplay = $('#intro-version-display');
        this.$introProjectsDisplay = $('#intro-projects-display');
        this.$autoOpenStatus = $('#dashboard-auto-open-status');

        this.$logContainer = $('#log-container');
        this.$errorContainer = $('#error-container');
        this.$saveLogsBtn = $('#save-logs-btn');
        this.$copyLogsBtn = $('#copy-logs-btn');
        this.$clearLogsBtn = $('#clear-logs-btn');
        this.$themeToggle = $('#theme-toggle');
        this.$themeIcon = $('#theme-icon');
        this.$themeText = $('#theme-text');
        this.$configDisplay = $('#config-display');
        this.$usageStatsGrid = $('#usage-stats-grid');
        this.$basicStatsDisplay = $('#basic-stats-display');
        this.$replStatsDisplay = $('#repl-stats-display');
        this.$refreshStats = $('#refresh-stats');
        this.$clearStats = $('#clear-stats');
        this.$availableModesDisplay = $('#available-modes-display');
        this.$availableContextsDisplay = $('#available-contexts-display');
        this.$modesCountBadge = $('#modes-count-badge');
        this.$contextsCountBadge = $('#contexts-count-badge');
        this.toolsFilterText = '';
        this.toolsActiveOnly = false;
        this.functionsFilterText = '';
        this.functionsActiveOnly = false;
        this.statsShowAll = { tool: false, repl: false };
        this.$addLanguageModal = $('#add-language-modal');
        this.$modalLanguageSelect = $('#modal-language-select');
        this.$modalLanguageCombobox = $('#modal-language-combobox');
        this.$modalLanguageOptions = $('#modal-language-options');
        this.$modalLanguageEmpty = $('#modal-language-empty');
        this.modalLanguageAvailable = [];
        this.$modalProjectName = $('#modal-project-name');
        this.$modalAddBtn = $('#modal-add-btn');
        this.$modalCancelBtn = $('#modal-cancel-btn');
        this.$modalClose = $('.modal-close');
        this.$removeLanguageModal = $('#remove-language-modal');
        this.$removeLanguageName = $('#remove-language-name');
        this.$removeModalOkBtn = $('#remove-modal-ok-btn');
        this.$removeModalCancelBtn = $('#remove-modal-cancel-btn');
        this.$modalCloseRemove = $('.modal-close-remove');
        this.$editMemoryModal = $('#edit-memory-modal');
        this.$editMemoryName = $('#edit-memory-name');
        this.$editMemoryRenameBtn = $('#edit-memory-rename-btn');
        this.$editMemoryRenameInput = $('#edit-memory-rename-input');
        this.$editMemoryContent = $('#edit-memory-content');
        this.$editMemorySaveBtn = $('#edit-memory-save-btn');
        this.$editMemoryCancelBtn = $('#edit-memory-cancel-btn');
        this.$modalCloseEditMemory = $('.modal-close-edit-memory');
        this.$deleteMemoryModal = $('#delete-memory-modal');
        this.$deleteMemoryName = $('#delete-memory-name');
        this.$deleteMemoryOkBtn = $('#delete-memory-ok-btn');
        this.$deleteMemoryCancelBtn = $('#delete-memory-cancel-btn');
        this.$modalCloseDeleteMemory = $('.modal-close-delete-memory');
        this.$createMemoryModal = $('#create-memory-modal');
        this.$createMemoryProjectName = $('#create-memory-project-name');
        this.$createMemoryNameInput = $('#create-memory-name-input');
        this.$createMemoryCreateBtn = $('#create-memory-create-btn');
        this.$createMemoryCancelBtn = $('#create-memory-cancel-btn');
        this.$modalCloseCreateMemory = $('.modal-close-create-memory');
        this.$activeExecutionQueueDisplay = $('#active-executions-display');
        this.$executionsQueueBadge = $('#executions-queue-badge');
        this.$lastExecutionDisplay = $('#last-execution-display');
        this.$cancelledExecutionsSection = $('#cancelled-executions-section');
        this.$cancelledExecutionsDisplay = $('#cancelled-executions-display');
        this.$cancelExecutionModal = $('#cancel-execution-modal');
        this.$cancelExecutionOkBtn = $('#cancel-execution-ok-btn');
        this.$cancelExecutionCancelBtn = $('#cancel-execution-cancel-btn');
        this.$modalCloseCancelExecution = $('.modal-close-cancel-execution');
        this.$editSerenaConfigModal = $('#edit-serena-config-modal');
        this.$editSerenaConfigContent = $('#edit-serena-config-content');
        this.$editSerenaConfigSaveBtn = $('#edit-serena-config-save-btn');
        this.$editSerenaConfigCancelBtn = $('#edit-serena-config-cancel-btn');
        this.$modalCloseEditSerenaConfig = $('.modal-close-edit-serena-config');
        this.$newsSection = $('#news-section');
        this.$newsDisplay = $('#news-display');

        // Chart references
        this.countChart = null;
        this.tokensChart = null;
        this.inputChart = null;
        this.outputChart = null;

        // Top-level workspace tab handlers
        this.$tabIntro.click(() => this.selectIntroTab(true));
        this.$projectTabsList.on('click', '.project-tab', function () {
            const port = Number($(this).attr('data-port'));
            if (!Number.isNaN(port)) {
                self.selectProjectTab(port);
            }
        });
        this.bindIdleAgentsPopover();
        this.$projectShutdownBtn.click(() => this.shutdown());

        // Intro tab handlers
        $('#dashboard-auto-open-enable').click(() => this.saveDashboardOpenOnLaunch(true));
        $('#dashboard-auto-open-disable').click(() => this.saveDashboardOpenOnLaunch(false));
        $('#edit-serena-config-btn').click(() => this.openEditSerenaConfigModal());
        this.$introProjectsDisplay.on('click', '.project-item.running-tab-link', function () {
            const port = Number($(this).attr('data-port'));
            if (!Number.isNaN(port)) {
                self.selectProjectTab(port);
            }
        });

        // Project sub-view handlers
        this.$saveLogsBtn.click(this.saveLogs.bind(this));
        this.$copyLogsBtn.click(this.copyLogs.bind(this));
        this.$clearLogsBtn.click(this.clearLogs.bind(this));
        this.$themeToggle.click(this.toggleTheme.bind(this));
        this.$refreshStats.click(this.loadStats.bind(this));
        this.$clearStats.click(this.clearStats.bind(this));
        this.$modalAddBtn.click(this.addLanguageFromModal.bind(this));
        this.$modalCancelBtn.click(this.closeLanguageModal.bind(this));
        this.$modalClose.click(this.closeLanguageModal.bind(this));
        this.bindLanguageCombobox();
        this.$removeModalOkBtn.click(this.confirmRemoveLanguageOk.bind(this));
        this.$removeModalCancelBtn.click(this.closeRemoveLanguageModal.bind(this));
        this.$modalCloseRemove.click(this.closeRemoveLanguageModal.bind(this));
        this.$editMemorySaveBtn.click(this.saveMemoryFromModal.bind(this));
        this.$editMemoryCancelBtn.click(this.closeEditMemoryModal.bind(this));
        this.$modalCloseEditMemory.click(this.closeEditMemoryModal.bind(this));
        this.$editMemoryContent.on('input', this.trackMemoryChanges.bind(this));
        this.$editMemoryRenameBtn.click(this.startMemoryRename.bind(this));
        this.$editMemoryRenameInput.keydown(function (e) {
            if (e.which === 13) {
                e.preventDefault();
                self.commitMemoryRename();
            } else if (e.which === 27) {
                e.preventDefault();
                self.cancelMemoryRename();
            }
        });
        this.$editMemoryRenameInput.on('blur', function () {
            self.cancelMemoryRename();
        });
        this.$deleteMemoryOkBtn.click(this.confirmDeleteMemoryOk.bind(this));
        this.$deleteMemoryCancelBtn.click(this.closeDeleteMemoryModal.bind(this));
        this.$modalCloseDeleteMemory.click(this.closeDeleteMemoryModal.bind(this));
        this.$createMemoryCreateBtn.click(this.createMemoryFromModal.bind(this));
        this.$createMemoryCancelBtn.click(this.closeCreateMemoryModal.bind(this));
        this.$modalCloseCreateMemory.click(this.closeCreateMemoryModal.bind(this));
        this.$createMemoryNameInput.keypress(function (e) {
            if (e.which === 13) {
                e.preventDefault();
                self.createMemoryFromModal();
            }
        });
        this.$cancelExecutionOkBtn.click(this.confirmCancelExecutionOk.bind(this));
        this.$cancelExecutionCancelBtn.click(this.closeCancelExecutionModal.bind(this));
        this.$modalCloseCancelExecution.click(this.closeCancelExecutionModal.bind(this));
        this.$editSerenaConfigSaveBtn.click(this.saveSerenaConfigFromModal.bind(this));
        this.$editSerenaConfigCancelBtn.click(this.closeEditSerenaConfigModal.bind(this));
        this.$modalCloseEditSerenaConfig.click(this.closeEditSerenaConfigModal.bind(this));

        // Project sub-page navigation
        $('[data-page]').click(function (e) {
            e.preventDefault();
            const page = $(this).data('page');
            self.navigateToPage(page);
        });

        // Close modals when clicking outside
        this.$addLanguageModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeLanguageModal();
        });
        this.$removeLanguageModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeRemoveLanguageModal();
        });
        this.$editMemoryModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeEditMemoryModal();
        });
        this.$deleteMemoryModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeDeleteMemoryModal();
        });
        this.$createMemoryModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeCreateMemoryModal();
        });
        this.$cancelExecutionModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeCancelExecutionModal();
        });
        this.$editSerenaConfigModal.click(function (e) {
            if ($(e.target).hasClass('modal')) self.closeEditSerenaConfigModal();
        });

        // Collapsible sections in project workspace
        $('.collapsible-header').click(function () {
            const $header = $(this);
            const $content = $header.next('.collapsible-content');
            const $icon = $header.find('.toggle-icon');

            $content.slideToggle(300);
            $icon.toggleClass('expanded');
        });

        // Add ESC key handler for closing modals
        $(document).keydown(function (e) {
            if (e.key === 'Escape' || e.keyCode === 27) {
                if (self.$addLanguageModal.is(':visible')) {
                    self.closeLanguageModal();
                } else if (self.$removeLanguageModal.is(':visible')) {
                    self.closeRemoveLanguageModal();
                } else if (self.$editMemoryModal.is(':visible')) {
                    self.closeEditMemoryModal();
                } else if (self.$deleteMemoryModal.is(':visible')) {
                    self.closeDeleteMemoryModal();
                } else if (self.$createMemoryModal.is(':visible')) {
                    self.closeCreateMemoryModal();
                } else if (self.$cancelExecutionModal.is(':visible')) {
                    self.closeCancelExecutionModal();
                } else if (self.$editSerenaConfigModal.is(':visible')) {
                    self.closeEditSerenaConfigModal();
                }
            }
        });

        // Notify hub when browser tab/window closes
        window.addEventListener('pagehide', () => {
            if (self.hubMode === 'hub' && navigator.sendBeacon) {
                const payload = new Blob(
                    [JSON.stringify({client_id: self.clientId})],
                    {type: 'application/json'}
                );
                navigator.sendBeacon('/api/client_disconnect', payload);
            }
        });

        // Initialize theme and banners
        this.initializeTheme();
        this.bannerRotation = new BannerRotation();

        // Start polling instances for the single-window tabbed UI
        this.startInstancesPolling();
    }

    // ===== Hub & Tab Management Methods =====

    getSelectedInstance() {
        if (typeof this.selectedTab !== 'number') {
            return null;
        }
        return this.instances.find(inst => inst.port === this.selectedTab) || null;
    }

    apiUrl(path) {
        const inst = this.getSelectedInstance();
        const base = inst ? (inst.api_base || '') : '';
        return base + path;
    }

    globalApiUrl(path) {
        const selected = this.getSelectedInstance();
        const target = selected || (this.instances.length > 0 ? this.instances[0] : null);
        if (!target) {
            return null;
        }
        return (target.api_base || '') + path;
    }

    startInstancesPolling() {
        this.pollInstances();
        this.instancesPollInterval = setInterval(this.pollInstances.bind(this), 1000);
    }

    isIdleUnassignedInstance(inst) {
        return !inst.project && (inst.state || 'idle') === 'idle';
    }

    partitionInstances(instances) {
        const primaryInstances = [];
        const idleUnassignedInstances = [];
        instances.forEach(inst => {
            if (this.isIdleUnassignedInstance(inst)) {
                idleUnassignedInstances.push(inst);
            } else {
                primaryInstances.push(inst);
            }
        });
        return {primaryInstances, idleUnassignedInstances};
    }

    bindIdleAgentsPopover() {
        const self = this;
        const trigger = this.$idleAgentsBtn.get(0);
        const popover = this.$idleAgentsPopover.get(0);
        if (!trigger || !popover) {
            return;
        }

        const hasNativePopover = Object.hasOwn(HTMLElement.prototype, 'popover');
        const supportsAnchorPosition = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('position-area: block-end');

        const syncExpanded = isOpen => {
            trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            if (isOpen && !supportsAnchorPosition) {
                self.repositionIdleAgentsPopover();
            }
        };

        if (hasNativePopover) {
            popover.addEventListener('toggle', event => {
                syncExpanded(event.newState === 'open');
            });
        } else {
            trigger.addEventListener('click', event => {
                event.stopPropagation();
                const isOpen = !popover.classList.contains(':popover-open');
                popover.classList.toggle(':popover-open', isOpen);
                syncExpanded(isOpen);
            });
            document.addEventListener('click', event => {
                if (popover.classList.contains(':popover-open') &&
                    !popover.contains(event.target) &&
                    !trigger.contains(event.target)) {
                    self.hideIdleAgentsPopover();
                }
            });
            document.addEventListener('keydown', event => {
                if (event.key === 'Escape' && popover.classList.contains(':popover-open')) {
                    self.hideIdleAgentsPopover();
                    trigger.focus({preventScroll: true});
                }
            });
        }

        if (!supportsAnchorPosition) {
            window.addEventListener('resize', () => {
                const isOpen = hasNativePopover ? popover.matches(':popover-open') : popover.classList.contains(':popover-open');
                if (isOpen) {
                    self.repositionIdleAgentsPopover();
                }
            });
        }

        this.$idleAgentsList.on('click', '.idle-agent-select-btn', function () {
            const port = Number($(this).closest('.idle-agent-row').attr('data-port'));
            if (!Number.isNaN(port)) {
                self.selectProjectTab(port);
                self.hideIdleAgentsPopover();
            }
        });

        this.$idleAgentsList.on('click', '.idle-agent-shutdown-btn', function (event) {
            event.stopPropagation();
            const port = Number($(this).closest('.idle-agent-row').attr('data-port'));
            if (!Number.isNaN(port)) {
                self.shutdownInstance(port);
            }
        });

        this.$idleAgentsShutdownAllBtn.click(() => this.shutdownAllIdleInstances());
    }

    repositionIdleAgentsPopover() {
        const trigger = this.$idleAgentsBtn.get(0);
        const popover = this.$idleAgentsPopover.get(0);
        if (!trigger || !popover) {
            return;
        }
        const anchorRect = trigger.getBoundingClientRect();
        const popoverRect = popover.getBoundingClientRect();
        const margin = 12;
        const left = Math.max(margin, Math.min(anchorRect.left, window.innerWidth - popoverRect.width - margin));
        const belowTop = anchorRect.bottom + 6;
        const top = belowTop + popoverRect.height + margin <= window.innerHeight
            ? belowTop
            : Math.max(margin, anchorRect.top - popoverRect.height - 6);
        popover.style.left = `${left}px`;
        popover.style.top = `${top}px`;
    }

    hideIdleAgentsPopover() {
        const popover = this.$idleAgentsPopover.get(0);
        const trigger = this.$idleAgentsBtn.get(0);
        if (!popover) {
            return;
        }
        if (Object.hasOwn(HTMLElement.prototype, 'popover')) {
            if (popover.matches(':popover-open')) {
                popover.hidePopover();
            }
        } else {
            popover.classList.remove(':popover-open');
            trigger?.setAttribute('aria-expanded', 'false');
        }
    }

    formatInstanceStartTime(startedAt) {
        if (!startedAt || typeof startedAt !== 'string') {
            return '';
        }
        const match = /T(\d{2}:\d{2}:\d{2})/.exec(startedAt);
        return match ? match[1] : startedAt;
    }

    pollInstances() {
        if (this.waitingForInstancesPoll) {
            return;
        }
        this.waitingForInstancesPoll = true;
        const self = this;

        $.ajax({
            url: '/api/instances?client_id=' + encodeURIComponent(this.clientId),
            type: 'GET',
            success: function (response) {
                const prevTotalCount = self.instances.length;
                const prevPrimaryCount = self.partitionInstances(self.instances).primaryInstances.length;
                self.hubMode = response.mode || 'standalone';
                self.instances = response.instances || [];
                const {primaryInstances, idleUnassignedInstances} = self.partitionInstances(self.instances);

                self.reconcileProjectTabs(primaryInstances, idleUnassignedInstances);

                // Update subbar status pill for active project tab
                const currentInst = self.getSelectedInstance();
                if (currentInst) {
                    self.updateProjectSubbarStatus(currentInst);
                }

                // Refresh global Intro metadata when first instance arrives or when last instance disconnects
                if (!self.newsLoadedOnce && self.instances.length > 0) {
                    self.newsLoadedOnce = true;
                    self.loadNews();
                    self.loadIntroOverview();
                } else if (prevTotalCount > 0 && self.instances.length === 0) {
                    self.newsLoadedOnce = false;
                    if (self.selectedTab === 'intro') {
                        self.loadIntroOverview();
                        self.loadNews();
                    }
                }

                // Handle incoming focus request from tray click or open_dashboard tool
                const focusReq = response.focus_request;
                if (focusReq && focusReq.seq > self.lastHandledFocusSeq && focusReq.port != null) {
                    self.lastHandledFocusSeq = focusReq.seq;
                    const targetExists = self.instances.some(inst => inst.port === focusReq.port);
                    if (targetExists) {
                        self.selectProjectTab(focusReq.port);
                        return;
                    }
                }

                // Initial tab selection: prefer project/active tabs, otherwise land on Intro rather than an idle SerenaAgent
                if (self.selectedTab === null) {
                    const hashPort = self.parsePortFromHash();
                    if (hashPort !== null && self.instances.some(inst => inst.port === hashPort)) {
                        self.selectProjectTab(hashPort);
                    } else if (primaryInstances.length > 0) {
                        self.selectProjectTab(primaryInstances[0].port);
                    } else {
                        self.selectIntroTab(false);
                    }
                    return;
                }

                // Auto-select first project when transitioning from 0 -> 1+ primary instances unless user chose Intro
                if (prevPrimaryCount === 0 && primaryInstances.length > 0 && self.selectedTab === 'intro' && !self.userExplicitlySelectedIntro) {
                    self.selectProjectTab(primaryInstances[0].port);
                    return;
                }

                // If currently selected project disappeared, move cleanly to another primary project or Intro
                if (typeof self.selectedTab === 'number' && !self.instances.some(inst => inst.port === self.selectedTab)) {
                    if (primaryInstances.length > 0) {
                        self.selectProjectTab(primaryInstances[0].port);
                    } else {
                        self.selectIntroTab(false);
                    }
                    return;
                }

                // Keep Intro Registered Projects list in sync while Intro tab is open
                if (self.selectedTab === 'intro' && self.globalOverviewData) {
                    self.displayIntroProjects(self.globalOverviewData.registered_projects);
                }
            },
            error: function (xhr, status, error) {
                console.error('Error polling instances:', error);
            },
            complete: function () {
                self.waitingForInstancesPoll = false;
            }
        });
    }

    parsePortFromHash() {
        const match = /^#port=(\d+)$/.exec(window.location.hash || '');
        return match ? Number(match[1]) : null;
    }

    reconcileProjectTabs(primaryInstances, idleUnassignedInstances = []) {
        const $list = this.$projectTabsList;
        const activePorts = new Set(primaryInstances.map(inst => String(inst.port)));

        // Remove tabs for stopped or grouped idle instances
        $list.children('.project-tab').each(function () {
            const portAttr = $(this).attr('data-port');
            if (!activePorts.has(portAttr)) {
                $(this).remove();
            }
        });

        // Disambiguate duplicate project names with #2, #3 suffixes
        const seenCounts = {};
        const displayLabels = primaryInstances.map(inst => {
            const base = inst.project || 'SerenaAgent';
            seenCounts[base] = (seenCounts[base] || 0) + 1;
            return seenCounts[base] > 1 ? `${base} #${seenCounts[base]}` : base;
        });

        primaryInstances.forEach((inst, index) => {
            const portStr = String(inst.port);
            const label = displayLabels[index];
            const state = inst.state || 'idle';
            const isSelected = this.selectedTab === inst.port;

            let $tab = $list.children(`.project-tab[data-port="${portStr}"]`);
            if ($tab.length === 0) {
                $tab = $(`
                    <button class="workspace-tab project-tab" role="tab" type="button" data-port="${portStr}">
                        <span class="tab-status-indicator"></span>
                        <span class="tab-label"></span>
                        <span class="tab-queue-badge" style="display:none"></span>
                        <span class="tab-progress-track" aria-hidden="true"><span class="tab-progress-bar"></span></span>
                    </button>
                `);
                $list.append($tab);
            } else if ($tab.index() !== index) {
                if (index === 0) {
                    $list.prepend($tab);
                } else {
                    $list.children('.project-tab').eq(index - 1).after($tab);
                }
            }

            $tab.toggleClass('active', isSelected);
            $tab.attr('aria-selected', isSelected ? 'true' : 'false');
            $tab.removeClass('state-running state-error state-idle').addClass('state-' + state);
            $tab.find('.tab-label').text(label);

            const $indicator = $tab.find('.tab-status-indicator');
            if (state === 'running') {
                if ($indicator.children('.tab-status-spinner').length === 0) {
                    $indicator.html('<span class="tab-status-spinner"></span>');
                }
            } else {
                const dotClass = 'tab-status-dot' + (inst.project ? '' : ' no-project');
                const $existingDot = $indicator.children('.tab-status-dot');
                if ($existingDot.length === 0) {
                    $indicator.html(`<span class="${dotClass}"></span>`);
                } else {
                    $existingDot.attr('class', dotClass);
                }
            }

            const $badge = $tab.find('.tab-queue-badge');
            if (state === 'running' && inst.queued_count > 1) {
                $badge.text(inst.queued_count).show();
            } else {
                $badge.hide();
            }

            const tooltipParts = [label];
            if (inst.project_path) {
                tooltipParts.push(inst.project_path);
            }
            if (state === 'running') {
                tooltipParts.push(inst.active_task_name ? ('Running: ' + inst.active_task_name) : 'Running');
            } else if (state === 'error') {
                tooltipParts.push('Last execution failed');
            } else {
                tooltipParts.push('Idle');
            }
            $tab.attr('title', tooltipParts.join(' — '));
        });

        this.reconcileIdleAgentsPopover(idleUnassignedInstances);
        this.$tabDivider.toggle(primaryInstances.length > 0 || idleUnassignedInstances.length > 0);
    }

    reconcileIdleAgentsPopover(idleInstances) {
        if (!idleInstances || idleInstances.length === 0) {
            this.hideIdleAgentsPopover();
            this.$idleAgentsGroup.hide();
            this.$idleAgentsBtn.removeClass('active');
            this.$idleAgentsList.empty();
            this.lastIdleAgentsSignature = null;
            return;
        }

        const hasSelectedIdle = idleInstances.some(inst => inst.port === this.selectedTab);
        this.$idleAgentsCount.text(String(idleInstances.length));
        this.$idleAgentsBtn.toggleClass('active', hasSelectedIdle);
        this.$idleAgentsShutdownAllBtn.toggle(idleInstances.length > 1);
        this.$idleAgentsGroup.show();

        const signature = idleInstances
            .map(inst => `${inst.port}:${inst.started_at || ''}:${this.selectedTab === inst.port ? 1 : 0}`)
            .join('|');
        if (signature === this.lastIdleAgentsSignature) {
            return;
        }
        this.lastIdleAgentsSignature = signature;

        const self = this;
        const $list = this.$idleAgentsList;
        $list.empty();

        idleInstances.forEach((inst, index) => {
            const label = idleInstances.length > 1 ? `SerenaAgent #${index + 1}` : 'SerenaAgent';
            const started = self.formatInstanceStartTime(inst.started_at);
            const subText = started ? `port ${inst.port} · ${started}` : `port ${inst.port}`;
            const isSelected = self.selectedTab === inst.port;

            const $row = $('<div class="idle-agent-row">').attr('data-port', String(inst.port));
            if (isSelected) {
                $row.addClass('active');
            }

            const $selectBtn = $('<button class="idle-agent-select-btn" type="button">');
            if (isSelected) {
                $selectBtn.attr('aria-current', 'true');
            }
            $selectBtn.append('<span class="tab-status-dot no-project" aria-hidden="true"></span>');
            const $meta = $('<span class="idle-agent-meta">');
            $meta.append($('<span class="idle-agent-name">').text(label));
            $meta.append($('<span class="idle-agent-sub">').text(subText));
            $selectBtn.append($meta);

            const $shutdownBtn = $('<button class="idle-agent-shutdown-btn" type="button">')
                .attr('title', `Shutdown ${label} (port ${inst.port})`)
                .attr('aria-label', `Shutdown ${label} on port ${inst.port}`)
                .text('×');

            $row.append($selectBtn, $shutdownBtn);
            $list.append($row);
        });
    }

    selectProjectTab(port) {
        const inst = this.instances.find(i => i.port === port);
        if (!inst) {
            return;
        }

        const isSameTab = this.selectedTab === port;
        this.selectedTab = port;
        this.userExplicitlySelectedIntro = false;

        if (!this.projectTabState[port]) {
            this.projectTabState[port] = {
                currentPage: 'overview',
                cancelledExecutions: [],
            };
        }

        // Update topbar tab highlights
        this.$tabIntro.removeClass('active').attr('aria-selected', 'false');
        this.$projectTabsList.children('.project-tab').each(function () {
            const matches = Number($(this).attr('data-port')) === port;
            $(this).toggleClass('active', matches).attr('aria-selected', matches ? 'true' : 'false');
        });
        const {idleUnassignedInstances} = this.partitionInstances(this.instances);
        this.reconcileIdleAgentsPopover(idleUnassignedInstances);

        this.$workspaceIntro.hide();
        this.$workspaceProject.show();
        this.updateTitle(inst.project || 'SerenaAgent');
        this.updateProjectHeaderBasics(inst);
        this.updateProjectSubbarStatus(inst);

        if (isSameTab && this.configData !== null) {
            return;
        }

        this.activeTabGeneration += 1;
        const generation = this.activeTabGeneration;
        this.stopPolling();

        // Reset per-view transient state for the newly selected project
        this.projectTrustTooltip?.destroy();
        this.projectTrustTooltip = null;
        this.configData = null;
        this.lastConfigDataJson = null;
        this.activeProjectName = inst.project || null;
        this.currentMaxIdx = -1;
        this.toolNames = [];
        this.waitingForConfigPollingResult = false;
        this.waitingForExecutionsPollingResult = false;
        this.cancelledExecutions = this.projectTabState[port].cancelledExecutions;
        this.toolsFilterText = '';
        this.toolsActiveOnly = false;
        this.functionsFilterText = '';
        this.functionsActiveOnly = false;
        this.statsShowAll = { tool: false, repl: false };

        this.destroyCharts();
        this.$configDisplay.html('<div class="loading">Loading configuration...</div>');
        this.$executionsQueueBadge.removeClass('state-running').addClass('state-idle').text('Idle');
        this.$activeExecutionQueueDisplay.empty().hide();
        this.$lastExecutionDisplay.html('<div class="loading">Loading...</div>');
        this.$usageStatsGrid.removeClass('two-cols');
        this.$basicStatsDisplay.html('<div class="loading">Loading stats...</div>');
        this.$replStatsDisplay.html('<div class="loading">Loading stats...</div>');
        $('#repl-stats-section').hide();
        this.$modesCountBadge.text('');
        this.$contextsCountBadge.text('');
        this.$availableModesDisplay.html('<div class="loading">Loading modes...</div>');
        this.$availableContextsDisplay.html('<div class="loading">Loading contexts...</div>');
        this.$logContainer.empty();
        this.$errorContainer.empty();
        this.updateLogButtons(false);
        this.displayCancelledExecutions();

        const targetPage = this.projectTabState[port].currentPage || 'overview';
        const self = this;
        this.loadToolNames(generation).always(function () {
            if (generation !== self.activeTabGeneration) {
                return;
            }
            self.navigateToPage(targetPage);
        });
    }

    selectIntroTab(userInitiated = true) {
        if (userInitiated) {
            this.userExplicitlySelectedIntro = true;
        }
        this.selectedTab = 'intro';
        this.activeTabGeneration += 1;
        this.stopPolling();

        this.$projectTabsList.children('.project-tab').removeClass('active').attr('aria-selected', 'false');
        this.$tabIntro.addClass('active').attr('aria-selected', 'true');
        const {idleUnassignedInstances} = this.partitionInstances(this.instances);
        this.reconcileIdleAgentsPopover(idleUnassignedInstances);

        this.$workspaceProject.hide();
        this.$workspaceIntro.show();
        document.title = 'Intro – Serena Dashboard';

        this.loadIntroOverview();
        this.loadNews();
    }

    updateProjectHeaderBasics(inst) {
        const displayName = inst.project || 'No Active Project';
        this.$projectHeaderName.text(displayName);
        if (inst.project_path) {
            this.$projectHeaderPath.text(inst.project_path).attr('title', inst.project_path).show();
        } else {
            this.$projectHeaderPath.text('').attr('title', '').hide();
        }
    }

    updateProjectSubbarStatus(inst) {
        const state = inst.state || 'idle';
        this.$projectStatusPill.removeClass('state-running state-error state-idle').addClass('state-' + state);
        if (state === 'running') {
            const taskLabel = inst.active_task_name ? inst.active_task_name : 'Working';
            const suffix = inst.queued_count > 1 ? ` (+${inst.queued_count - 1} queued)` : '';
            this.$projectStatusPill.text('Running: ' + taskLabel + suffix);
        } else if (state === 'error') {
            this.$projectStatusPill.text('Last execution failed');
        } else {
            this.$projectStatusPill.text(inst.project ? 'Idle' : 'No project loaded');
        }
    }

    destroyCharts() {
        if (this.countChart) {
            this.countChart.destroy();
            this.countChart = null;
        }
        if (this.tokensChart) {
            this.tokensChart.destroy();
            this.tokensChart = null;
        }
        if (this.inputChart) {
            this.inputChart.destroy();
            this.inputChart = null;
        }
        if (this.outputChart) {
            this.outputChart.destroy();
            this.outputChart = null;
        }
    }

    navigateToPage(page) {
        if (typeof this.selectedTab !== 'number') {
            return;
        }

        $('.page-view').hide();
        $('#page-' + page).show();

        $('[data-page]').removeClass('active');
        $('[data-page="' + page + '"]').addClass('active');

        this.currentPage = page;
        if (this.projectTabState[this.selectedTab]) {
            this.projectTabState[this.selectedTab].currentPage = page;
        }

        this.stopPolling();

        if (page === 'overview') {
            this.startConfigPolling();
            this.startExecutionsPolling();
        } else if (page === 'logs') {
            this.loadLogs();
        } else if (page === 'stats') {
            this.loadStats();
        }
    }

    stopPolling() {
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
        }
        if (this.configPollInterval) {
            clearInterval(this.configPollInterval);
            this.configPollInterval = null;
        }
        if (this.executionsPollInterval) {
            clearInterval(this.executionsPollInterval);
            this.executionsPollInterval = null;
        }
    }

    // ===== Intro Overview Methods =====

    loadIntroOverview() {
        const url = this.globalApiUrl('/get_config_overview');
        if (!url) {
            this.globalOverviewData = null;
            this.$introVersionDisplay.text('No active Serena server connected.');
            this.$introProjectsDisplay.html('<div class="no-stats-message">Start a Serena server to see registered projects.</div>');
            $('#edit-serena-config-btn').prop('disabled', true);
            $('#dashboard-auto-open-enable, #dashboard-auto-open-disable').prop('disabled', true);
            return;
        }

        $('#edit-serena-config-btn').prop('disabled', false);
        $('#dashboard-auto-open-enable, #dashboard-auto-open-disable').prop('disabled', false);

        const generation = this.activeTabGeneration;
        const self = this;
        $.ajax({
            url: url,
            type: 'GET',
            success: function (response) {
                self.globalOverviewData = response;
                self.webDashboardOpenOnLaunch = response.web_dashboard_open_on_launch;
                self.updateIntroUnreadDot();
                if (self.selectedTab === 'intro' && generation === self.activeTabGeneration) {
                    self.displayIntroOverview(response);
                }
            },
            error: function (xhr, status, error) {
                console.error('Error loading intro overview:', error);
            }
        });
    }

    displayIntroOverview(config) {
        let versionHtml = '<span>Version <strong>' + this.escapeHtml(config.serena_version) + '</strong></span>';
        if (config.newer_serena_version) {
            versionHtml += ' <a class="newer-version-badge" href="https://github.com/oraios/serena/releases" target="_blank" rel="noopener">'
                + 'newer version available: ' + this.escapeHtml(config.newer_serena_version) + '</a>';
        }
        this.$introVersionDisplay.html(versionHtml);

        this.updateLaunchPreferenceButtons(config.web_dashboard_open_on_launch);
        this.displayIntroProjects(config.registered_projects);
    }

    updateLaunchPreferenceButtons(value) {
        const $enableBtn = $('#dashboard-auto-open-enable');
        const $disableBtn = $('#dashboard-auto-open-disable');
        $enableBtn.toggleClass('btn-selected-pref', value === true);
        $disableBtn.toggleClass('btn-selected-pref', value === false);

        if (value === true) {
            this.$autoOpenStatus.text('Current: Open automatically on start');
        } else if (value === false) {
            this.$autoOpenStatus.text('Current: Disabled on start');
        } else {
            this.$autoOpenStatus.text('Not yet configured');
        }
    }

    updateIntroUnreadDot() {
        const hasAttention = this.unreadNewsCount > 0 || this.webDashboardOpenOnLaunch === null;
        this.$introUnreadDot.toggle(hasAttention);
    }

    displayIntroProjects(projects) {
        if (!projects || projects.length === 0) {
            this.$introProjectsDisplay.html('<div class="no-stats-message">No projects registered.</div>');
            return;
        }

        const runningByName = {};
        this.instances.forEach(inst => {
            if (inst.project && !(inst.project in runningByName)) {
                runningByName[inst.project] = inst;
            }
        });

        let html = '';
        const self = this;
        projects.forEach(function (project) {
            const runningInst = runningByName[project.name];
            const activeClass = runningInst ? ' active running-tab-link' : '';
            const portAttr = runningInst ? (' data-port="' + runningInst.port + '"') : '';
            html += '<div class="project-item' + activeClass + '"' + portAttr + '>';
            html += '<div class="project-item-header">';
            html += '<div class="project-name" title="' + self.escapeHtml(project.name) + '">' + self.escapeHtml(project.name) + '</div>';
            if (runningInst) {
                const badgeText = runningInst.state === 'running' ? 'Running' : 'Open tab';
                html += '<span class="project-running-badge">' + badgeText + '</span>';
            }
            html += '</div>';
            html += '<div class="project-path" title="' + self.escapeHtml(project.path) + '">' + self.escapeHtml(project.path) + '</div>';
            html += '</div>';
        });

        this.$introProjectsDisplay.html(html);
    }

    // ===== Config Overview Methods =====

    loadConfigOverview() {
        if (typeof this.selectedTab !== 'number') {
            return;
        }
        if (this.waitingForConfigPollingResult) {
            return;
        }
        this.waitingForConfigPollingResult = true;
        const generation = this.activeTabGeneration;
        const self = this;

        $.ajax({
            url: this.apiUrl('/get_config_overview'),
            type: 'GET',
            success: function (response) {
                if (generation !== self.activeTabGeneration) {
                    return;
                }
                self.globalOverviewData = response;
                self.webDashboardOpenOnLaunch = response.web_dashboard_open_on_launch;
                self.updateIntroUnreadDot();

                const currentConfigJson = JSON.stringify(response);
                const hasChanged = self.lastConfigDataJson !== currentConfigJson;

                if (hasChanged) {
                    self.lastConfigDataJson = currentConfigJson;
                    self.configData = response;
                    self.jetbrainsMode = response.jetbrains_mode;
                    self.activeProjectName = response.active_project.name;
                    self.displayConfig(response);
                    self.displayBasicStats(response.tool_stats_summary, self.$basicStatsDisplay, 'No tool usage stats collected yet.', 'tool');
                    const isRepl = response.agent_interface === 'REPL';
                    $('#repl-stats-section').toggle(isRepl);
                    self.$usageStatsGrid.toggleClass('two-cols', isRepl);
                    if (isRepl) {
                        self.displayBasicStats(response.repl_stats_summary, self.$replStatsDisplay, 'No REPL function usage stats collected yet.', 'repl');
                    }
                    self.displayAvailableModes(response.available_modes);
                    self.displayAvailableContexts(response.available_contexts);
                }
            },
            error: function (xhr, status, error) {
                if (generation !== self.activeTabGeneration) {
                    return;
                }
                console.error('Error loading config overview:', error);
                self.$configDisplay.html('<div class="error-message">Error loading configuration</div>');
                self.$basicStatsDisplay.html('<div class="error-message">Error loading stats</div>');
                self.$availableModesDisplay.html('<div class="error-message">Error loading modes</div>');
                self.$availableContextsDisplay.html('<div class="error-message">Error loading contexts</div>');
            },
            complete: function () {
                self.waitingForConfigPollingResult = false;
            }
        });
    }

    saveDashboardOpenOnLaunch(value) {
        const url = this.globalApiUrl('/save_web_dashboard_open_on_launch');
        if (!url) {
            alert('No active Serena server is available to save this preference.');
            return;
        }
        const self = this;
        $.ajax({
            url: url,
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({web_dashboard_open_on_launch: value}),
            success: (response) => {
                if (response.status !== 'success') {
                    alert(response.message || 'Could not queue the preference change. Please reload to try again.');
                    return;
                }
                self.webDashboardOpenOnLaunch = value;
                self.updateLaunchPreferenceButtons(value);
                self.updateIntroUnreadDot();
            },
            error: () => {
                alert('Could not queue the preference change. Please reload to try again.');
            }
        });
    }

    startConfigPolling() {
        this.loadConfigOverview();
        this.configPollInterval = setInterval(this.loadConfigOverview.bind(this), 1000);
    }

    startExecutionsPolling() {
        this.loadExecutions();
        this.executionsPollInterval = setInterval(this.loadExecutions.bind(this), 1000);
    }

    displayProjectHeaderTrust(config) {
        this.projectTrustTooltip?.destroy();
        this.projectTrustTooltip = null;

        if (config.active_project && config.active_project.name && config.active_project.is_trusted === false) {
            this.$projectHeaderTrust.html(
                '<span class="project-trust-indicator">'
                + '<a id="project-untrusted" href="https://oraios.github.io/serena/02-usage/050_configuration.html#trusted-projects" '
                + 'target="_blank" rel="noopener noreferrer" aria-describedby="project-trust-tooltip">[untrusted]</a>'
                + '<span id="project-trust-tooltip" class="dashboard-tooltip" role="tooltip" hidden>'
                + '<strong>Untrusted projects are subject to several limitations:</strong>'
                + '<span>In particular, some project settings (e.g. LS-specific settings, activation commands) '
                + 'will be ignored, and symbolic links within the project will not be followed.</span>'
                + '<span class="tooltip-hint">Click to learn more.</span></span></span>'
            );
            const trustIndicator = document.getElementById('project-untrusted');
            if (trustIndicator) {
                this.projectTrustTooltip = new DashboardTooltip(trustIndicator, document.getElementById('project-trust-tooltip'));
            }
        } else {
            this.$projectHeaderTrust.empty();
        }
    }

    displayConfig(config) {
        try {
            // Update sub-bar project identity and trust indicator
            const projectName = config.active_project?.name || 'No Active Project';
            this.$projectHeaderName.text(projectName);
            if (config.active_project?.path) {
                this.$projectHeaderPath.text(config.active_project.path).attr('title', config.active_project.path).show();
            } else {
                this.$projectHeaderPath.text('').attr('title', '').hide();
            }
            this.displayProjectHeaderTrust(config);
            this.updateTitle(config.active_project?.name);

            const wasToolsExpanded = $('#tools-content').is(':visible');
            const wasFunctionsExpanded = $('#functions-content').is(':visible');
            const wasMemoriesExpanded = $('#memories-content').is(':visible');

            let html = '<div class="config-grid">';

            // Scalar metadata fields
            html += '<div class="config-kv">';
            html += '<div class="config-label">Active Project</div>';
            html += '<div class="config-value">';
            if (config.active_project.name && config.active_project.path) {
                const configPath = config.active_project.path + '/.serena/project.yml';
                html += '<span title="Project configuration in ' + this.escapeHtml(configPath) + '">'
                    + this.escapeHtml(config.active_project.name) + '</span>';
            } else {
                html += this.escapeHtml(config.active_project.name || 'None');
            }
            html += '</div></div>';

            html += '<div class="config-kv">';
            html += '<div class="config-label">Interface</div>';
            html += '<div class="config-value">' + this.escapeHtml(config.agent_interface) + '</div>';
            html += '</div>';

            html += '<div class="config-kv">';
            html += '<div class="config-label">Backend</div>';
            html += '<div class="config-value">' + this.escapeHtml(config.language_backend) + '</div>';
            html += '</div>';

            html += '<div class="config-kv">';
            html += '<div class="config-label">Context</div>';
            html += '<div class="config-value"><span title="' + this.escapeHtml(config.context.path) + '">'
                + this.escapeHtml(config.context.name) + '</span></div>';
            html += '</div>';

            html += '<div class="config-kv">';
            html += '<div class="config-label">File Encoding</div>';
            html += '<div class="config-value">' + this.escapeHtml(config.encoding || 'N/A') + '</div>';
            html += '</div>';

            if (!this.jetbrainsMode) {
                html += '<div class="config-kv config-kv-wide">';
                html += '<div class="config-label">Language Servers</div>';
                html += '<div class="config-value">';
                if (config.languages && config.languages.length > 0) {
                    html += '<div class="languages-container">';
                    config.languages.forEach(language => {
                        const isRemovable = config.languages.length > 1;
                        html += '<div class="language-badge' + (isRemovable ? ' removable' : '') + '">';
                        html += this.escapeHtml(language);
                        if (isRemovable) {
                            html += '<span class="language-remove" data-language="' + this.escapeHtml(language) + '">&times;</span>';
                        }
                        html += '</div>';
                    });
                    if (config.active_project && config.active_project.name) {
                        if (this.isAddingLanguage) {
                            html += '<div id="add-language-spinner" class="language-spinner">';
                        } else {
                            html += '<button id="add-language-btn" class="btn language-add-btn">+ Add</button>';
                            html += '<div id="add-language-spinner" class="language-spinner" style="display:none;">';
                        }
                        html += '<div class="spinner"></div></div>';
                    }
                    html += '</div>';
                } else {
                    html += 'N/A';
                }
                html += '</div></div>';
            }

            // Active Modes (wide row)
            html += '<div class="config-kv config-kv-wide">';
            html += '<div class="config-label">Active Modes</div>';
            html += '<div class="config-value">';
            if (config.modes.length > 0) {
                const modeSpans = config.modes.map(mode =>
                    '<span title="' + this.escapeHtml(mode.path) + '">' + this.escapeHtml(mode.name) + '</span>'
                );
                html += modeSpans.join(', ');
            } else {
                html += 'None';
            }
            html += '</div></div>';

            html += '</div>';

            // Tools (active + disabled merged) - collapsible with filter
            const activeTools = Array.isArray(config.active_tools) ? config.active_tools : [];
            const activeToolSet = new Set(activeTools);
            const disabledTools = Array.isArray(config.available_tools)
                ? config.available_tools.filter(tool => !activeToolSet.has(tool.name)).map(tool => tool.name)
                : [];
            const allTools = [
                ...activeTools.slice().sort().map(name => ({ name, isActive: true })),
                ...disabledTools.slice().sort().map(name => ({ name, isActive: false })),
            ];
            html += '<div class="config-subsection">';
            html += '<h3 class="collapsible-header collapsible-header-sub" id="tools-header">';
            html += '<span>Tools (' + activeTools.length + '/' + allTools.length + ')</span>';
            html += '<span class="toggle-icon' + (wasToolsExpanded ? ' expanded' : '') + '">▼</span>';
            html += '</h3>';
            html += '<div class="collapsible-content" id="tools-content" style="' + (wasToolsExpanded ? '' : 'display:none;') + '">';
            html += '<div class="subsection-filter-bar">';
            html += '<input type="search" id="tools-filter-input" class="subsection-filter-input" placeholder="Filter tools..." value="' + this.escapeHtml(this.toolsFilterText) + '">';
            html += '<button type="button" id="tools-active-only-btn" class="filter-toggle-pill' + (this.toolsActiveOnly ? ' active' : '') + '">Active only</button>';
            html += '</div>';
            html += '<div class="tools-grid" id="tools-grid">';
            allTools.forEach(tool => {
                const stateClass = tool.isActive ? ' active' : ' disabled';
                const statusIcon = tool.isActive ? '●' : '○';
                const title = tool.name + (tool.isActive ? ' (active)' : ' (disabled)');
                html += '<div class="tool-item tool-status-item' + stateClass + '" data-name="' + this.escapeHtml(tool.name.toLowerCase()) + '" data-active="' + (tool.isActive ? 'true' : 'false') + '" title="' + this.escapeHtml(title) + '">';
                html += '<span class="tool-status-icon" aria-hidden="true">' + statusIcon + '</span>';
                html += '<span class="tool-name-text">' + this.escapeHtml(tool.name) + '</span>';
                html += '</div>';
            });
            html += '</div>';
            html += '<div id="tools-filter-empty" class="filter-empty-message" style="display:none;">No matching tools.</div>';
            html += '</div></div>';

            // Active functions of the REPL's facades - collapsible with filter (REPL interface only)
            if (config.facades) {
                const enabledMethodCount = config.facades.reduce((count, facade) =>
                    count + facade.methods.filter(method => method.is_enabled).length, 0);
                const totalMethodCount = config.facades.reduce((count, facade) =>
                    count + facade.methods.length, 0);
                html += '<div class="config-subsection">';
                html += '<h3 class="collapsible-header collapsible-header-sub" id="functions-header">';
                html += '<span>Functions (' + enabledMethodCount + '/' + totalMethodCount + ')</span>';
                html += '<span class="toggle-icon' + (wasFunctionsExpanded ? ' expanded' : '') + '">▼</span>';
                html += '</h3>';
                html += '<div class="collapsible-content" id="functions-content" style="' + (wasFunctionsExpanded ? '' : 'display:none;') + '">';
                html += '<div class="subsection-filter-bar">';
                html += '<input type="search" id="functions-filter-input" class="subsection-filter-input" placeholder="Filter functions..." value="' + this.escapeHtml(this.functionsFilterText) + '">';
                html += '<button type="button" id="functions-active-only-btn" class="filter-toggle-pill' + (this.functionsActiveOnly ? ' active' : '') + '">Active only</button>';
                html += '</div>';
                html += '<div id="functions-list">';
                config.facades.forEach(facade => {
                    html += '<div class="facade-block">';
                    html += '<div class="facade-name' + (facade.is_enabled ? '' : ' disabled') + '">s.' + this.escapeHtml(facade.name) + '</div>';
                    html += '<div class="tools-grid">';
                    facade.methods.forEach(method => {
                        const fullName = facade.name + '.' + method.name;
                        const title = fullName + (method.is_enabled ? '' : ' (disabled)');
                        html += '<div class="tool-item' + (method.is_enabled ? '' : ' disabled') + '" data-name="' + this.escapeHtml(fullName.toLowerCase()) + '" data-active="' + (method.is_enabled ? 'true' : 'false') + '" title="' + this.escapeHtml(title) + '">'
                            + this.escapeHtml(method.name) + '</div>';
                    });
                    html += '</div></div>';
                });
                html += '</div>';
                html += '<div id="functions-filter-empty" class="filter-empty-message" style="display:none;">No matching functions.</div>';
                html += '</div></div>';
            }

            // Available memories - collapsible (project-specific)
            if (config.active_project && config.active_project.name) {
                html += '<div class="config-subsection">';
                html += '<h3 class="collapsible-header collapsible-header-sub" id="memories-header">';
                const memoryCount = (config.available_memories && config.available_memories.length) || 0;
                html += '<span>Available Memories (' + memoryCount + ')</span>';
                html += '<span class="toggle-icon' + (wasMemoriesExpanded ? ' expanded' : '') + '">▼</span>';
                html += '</h3>';
                html += '<div class="collapsible-content memories-container" id="memories-content" style="' + (wasMemoriesExpanded ? '' : 'display:none;') + '">';
                if (config.available_memories && config.available_memories.length > 0) {
                    config.available_memories.forEach(memory => {
                        const escMem = this.escapeHtml(memory);
                        html += '<div class="memory-item removable" data-memory="' + escMem + '">';
                        html += escMem;
                        html += '<span class="memory-remove" data-memory="' + escMem + '">&times;</span>';
                        html += '</div>';
                    });
                }
                html += '<button id="create-memory-btn" class="memory-add-btn">+ Add Memory</button>';
                html += '</div></div>';
            }

            this.$configDisplay.html(html);

            const self = this;
            $('#add-language-btn').click(this.openLanguageModal.bind(this));

            $('.language-remove').click(function (e) {
                e.preventDefault();
                e.stopPropagation();
                self.confirmRemoveLanguage($(this).data('language'));
            });

            $('.memory-item').click(function (e) {
                e.preventDefault();
                self.openEditMemoryModal($(this).data('memory'));
            });

            $('.memory-remove').click(function (e) {
                e.preventDefault();
                e.stopPropagation();
                self.confirmDeleteMemory($(this).data('memory'));
            });

            $('#create-memory-btn').click(this.openCreateMemoryModal.bind(this));

            $('#functions-header').click(function () {
                $('#functions-content').slideToggle(200);
                $(this).find('.toggle-icon').toggleClass('expanded');
            });

            $('#tools-header').click(function () {
                $('#tools-content').slideToggle(200);
                $(this).find('.toggle-icon').toggleClass('expanded');
            });

            $('#memories-header').click(function () {
                $('#memories-content').slideToggle(200);
                $(this).find('.toggle-icon').toggleClass('expanded');
            });

            $('#tools-filter-input').on('input', function () {
                self.toolsFilterText = $(this).val();
                self.applyToolsFilter();
            });

            $('#tools-active-only-btn').click(function () {
                self.toolsActiveOnly = !self.toolsActiveOnly;
                $(this).toggleClass('active', self.toolsActiveOnly);
                self.applyToolsFilter();
            });

            $('#functions-filter-input').on('input', function () {
                self.functionsFilterText = $(this).val();
                self.applyFunctionsFilter();
            });

            $('#functions-active-only-btn').click(function () {
                self.functionsActiveOnly = !self.functionsActiveOnly;
                $(this).toggleClass('active', self.functionsActiveOnly);
                self.applyFunctionsFilter();
            });

            this.applyToolsFilter();
            this.applyFunctionsFilter();
        } catch (error) {
            console.error('Error in displayConfig:', error);
            this.$configDisplay.html('<div class="error-message">Error displaying configuration: ' + error.message + '</div>');
        }
    }

    applyToolsFilter() {
        const query = (this.toolsFilterText || '').trim().toLowerCase();
        const activeOnly = Boolean(this.toolsActiveOnly);
        let visibleCount = 0;

        $('#tools-grid .tool-item').each(function () {
            const $item = $(this);
            const name = String($item.attr('data-name') || '');
            const isActive = $item.attr('data-active') === 'true';
            const matchesQuery = !query || name.includes(query);
            const matchesState = !activeOnly || isActive;
            const visible = matchesQuery && matchesState;
            $item.toggle(visible);
            if (visible) {
                visibleCount++;
            }
        });

        $('#tools-filter-empty').toggle(visibleCount === 0);
    }

    applyFunctionsFilter() {
        const query = (this.functionsFilterText || '').trim().toLowerCase();
        const activeOnly = Boolean(this.functionsActiveOnly);
        let totalVisible = 0;

        $('#functions-list .facade-block').each(function () {
            const $block = $(this);
            let blockVisible = 0;
            $block.find('.tool-item').each(function () {
                const $item = $(this);
                const name = String($item.attr('data-name') || '');
                const isActive = $item.attr('data-active') === 'true';
                const matchesQuery = !query || name.includes(query);
                const matchesState = !activeOnly || isActive;
                const visible = matchesQuery && matchesState;
                $item.toggle(visible);
                if (visible) {
                    blockVisible++;
                    totalVisible++;
                }
            });
            $block.toggle(blockVisible > 0);
        });

        $('#functions-filter-empty').toggle(totalVisible === 0);
    }

    displayBasicStats(stats, $display, emptyMessage, statsKey) {
        if (!stats || Object.keys(stats).length === 0) {
            $display.html('<div class="no-stats-message">' + emptyMessage + '</div>');
            return;
        }

        const DEFAULT_LIMIT = 8;
        const sortedTools = Object.keys(stats).sort((a, b) => stats[b].num_calls - stats[a].num_calls);
        const maxCalls = Math.max(...sortedTools.map(tool => stats[tool].num_calls));
        const showAll = statsKey ? Boolean(this.statsShowAll[statsKey]) : true;
        const visibleTools = (!showAll && sortedTools.length > DEFAULT_LIMIT)
            ? sortedTools.slice(0, DEFAULT_LIMIT)
            : sortedTools;

        let html = '';
        visibleTools.forEach(toolName => {
            const count = stats[toolName].num_calls;
            const percentage = maxCalls > 0 ? (count / maxCalls * 100) : 0;
            const escName = this.escapeHtml(toolName);

            html += '<div class="stat-bar-container">';
            html += '<div class="stat-tool-name" title="' + escName + '">' + escName + '</div>';
            html += '<div class="bar-wrapper">';
            html += '<div class="bar" style="width: ' + percentage + '%"></div>';
            html += '</div>';
            html += '<div class="stat-count">' + count + '</div>';
            html += '</div>';
        });

        if (statsKey && sortedTools.length > DEFAULT_LIMIT) {
            const label = showAll ? 'Show top ' + DEFAULT_LIMIT : 'Show all (' + sortedTools.length + ')';
            html += '<button type="button" class="stats-toggle-btn">' + label + '</button>';
        }

        $display.html(html);

        if (statsKey && sortedTools.length > DEFAULT_LIMIT) {
            const self = this;
            $display.find('.stats-toggle-btn').click(function () {
                self.statsShowAll[statsKey] = !self.statsShowAll[statsKey];
                self.displayBasicStats(stats, $display, emptyMessage, statsKey);
            });
        }
    }

    displayAvailableModes(modes) {
        if (!modes || modes.length === 0) {
            this.$modesCountBadge.text('(0)');
            this.$availableModesDisplay.html('<div class="no-stats-message">No modes available.</div>');
            return;
        }

        const activeCount = modes.filter(mode => mode.is_active).length;
        this.$modesCountBadge.text('(' + activeCount + '/' + modes.length + ')');

        const sortedModes = modes.slice().sort((a, b) => Number(b.is_active) - Number(a.is_active));
        let html = '';
        sortedModes.forEach(mode => {
            const activeClass = mode.is_active ? ' active' : '';
            html += '<div class="info-pill' + activeClass + '" title="' + this.escapeHtml(mode.path) + '">'
                + this.escapeHtml(mode.name) + '</div>';
        });

        this.$availableModesDisplay.html(html);
    }

    displayAvailableContexts(contexts) {
        if (!contexts || contexts.length === 0) {
            this.$contextsCountBadge.text('(0)');
            this.$availableContextsDisplay.html('<div class="no-stats-message">No contexts available.</div>');
            return;
        }

        const activeCount = contexts.filter(context => context.is_active).length;
        this.$contextsCountBadge.text('(' + activeCount + '/' + contexts.length + ')');

        const sortedContexts = contexts.slice().sort((a, b) => Number(b.is_active) - Number(a.is_active));
        let html = '';
        sortedContexts.forEach(context => {
            const activeClass = context.is_active ? ' active' : '';
            html += '<div class="info-pill' + activeClass + '" title="' + this.escapeHtml(context.path) + '">'
                + this.escapeHtml(context.name) + '</div>';
        });

        this.$availableContextsDisplay.html(html);
    }

    // ===== Executions Methods =====

    loadQueuedExecutions(onComplete, generation) {
        const self = this;
        $.ajax({
            url: this.apiUrl('/queued_task_executions'),
            type: 'GET',
            success: function (response) {
                if (generation !== self.activeTabGeneration) return;
                if (response.status === 'success') {
                    self.displayActiveExecutionsQueue(response.queued_executions || []);
                } else {
                    console.error('Error loading executions:', response.message);
                }
            },
            error: function (xhr, status, error) {
                if (generation !== self.activeTabGeneration) return;
                console.error('Error loading executions:', error);
                self.$activeExecutionQueueDisplay.html('<div class="error-message">Error loading executions</div>').show();
            },
            complete: onComplete
        });
    }

    loadLastExecution(onComplete, generation) {
        const self = this;
        $.ajax({
            url: this.apiUrl('/last_execution'),
            type: 'GET',
            success: function (response) {
                if (generation !== self.activeTabGeneration) return;
                if (response.status === 'success') {
                    if (response.last_execution !== null && response.last_execution.logged) {
                        self.displayLastExecution(response.last_execution);
                    } else {
                        self.displayLastExecution(null);
                    }
                } else {
                    console.error('Error loading last execution:', response.message);
                }
            },
            error: function (xhr, status, error) {
                if (generation !== self.activeTabGeneration) return;
                console.error('Error loading last execution:', error);
                self.$lastExecutionDisplay.html('<div class="error-message">Error loading last execution</div>');
            },
            complete: onComplete
        });
    }

    loadExecutions() {
        if (typeof this.selectedTab !== 'number') {
            return;
        }
        const self = this;
        if (this.waitingForExecutionsPollingResult) {
            return;
        }
        const generation = this.activeTabGeneration;
        this.waitingForExecutionsPollingResult = true;
        this.loadQueuedExecutions(function () {
            if (generation !== self.activeTabGeneration) {
                self.waitingForExecutionsPollingResult = false;
                return;
            }
            self.loadLastExecution(function () {
                self.waitingForExecutionsPollingResult = false;
            }, generation);
        }, generation);
    }

    displayActiveExecutionsQueue(executions) {
        const loggedExecutions = (executions || []).filter(execution => execution.logged);
        if (loggedExecutions.length === 0) {
            this.$executionsQueueBadge
                .removeClass('state-running')
                .addClass('state-idle')
                .text('Idle · 0 queued');
            this.$activeExecutionQueueDisplay.empty().hide();
            this.displayCancelledExecutions();
            return;
        }

        const runningCount = loggedExecutions.filter(execution => execution.is_running).length;
        const queuedCount = loggedExecutions.length - runningCount;
        const badgeParts = [];
        if (runningCount > 0) {
            badgeParts.push(runningCount + ' running');
        }
        if (queuedCount > 0) {
            badgeParts.push(queuedCount + ' queued');
        }
        this.$executionsQueueBadge
            .removeClass('state-idle')
            .addClass('state-running')
            .text(badgeParts.join(' · '));

        let html = '<div class="execution-list">';
        const self = this;

        loggedExecutions.forEach(function (execution) {
            const isRunning = execution.is_running;

            let itemClass = 'execution-item';
            if (isRunning) {
                itemClass += ' running';
            }

            const executionJson = JSON.stringify(execution).replace(/'/g, '&#39;');
            html += '<div class="' + itemClass + '" data-task-id="' + execution.task_id + '" data-execution=\'' + executionJson + '\'>';
            if (isRunning) {
                html += '<div class="execution-spinner"></div>';
            }
            html += '<div class="execution-name">' + self.escapeHtml(execution.name) + '</div>';
            html += '<div class="execution-meta">' + (isRunning ? '' : 'queued · ') + '#' + execution.task_id + '</div>';
            html += '<button class="execution-cancel-btn" data-task-id="' + execution.task_id + '" data-is-running="' + isRunning + '">✕</button>';
            html += '</div>';
        });

        html += '</div>';
        this.$activeExecutionQueueDisplay.html(html).show();

        $('.execution-cancel-btn').click(function (e) {
            e.preventDefault();
            const $item = $(this).closest('.execution-item');
            const executionDataStr = $item.attr('data-execution');
            if (executionDataStr) {
                const executionData = JSON.parse(executionDataStr.replace(/&#39;/g, "'"));
                self.confirmCancelExecution(executionData);
            }
        });

        this.displayCancelledExecutions();
    }

    displayLastExecution(execution) {
        if (!execution) {
            this.$lastExecutionDisplay.html('<div class="no-stats-message">No executions yet.</div>');
            return;
        }

        const isSuccess = execution.finished_successfully;
        let html = '<div class="last-execution-container' + (isSuccess ? '' : ' error') + '">';
        html += '<div class="last-execution-icon-container">' + (isSuccess ? '✓' : '✕') + '</div>';
        html += '<div class="last-execution-body">';
        html += '<div class="last-execution-status">' + (isSuccess ? 'Succeeded' : 'Failed') + '</div>';
        html += '<div class="last-execution-name">' + this.escapeHtml(execution.name) + '</div>';
        html += '</div>';
        html += '<div class="execution-meta">#' + execution.task_id + '</div>';
        html += '</div>';

        this.$lastExecutionDisplay.html(html);
    }

    displayCancelledExecutions() {
        const self = this;
        const cancelledExecs = self.cancelledExecutions || [];

        if (cancelledExecs.length === 0) {
            this.$cancelledExecutionsSection.hide();
            return;
        }

        this.$cancelledExecutionsSection.show();

        let html = '<div class="execution-list">';
        cancelledExecs.forEach(function (execution) {
            const isAbandoned = execution.is_running;
            html += '<div class="execution-item ' + (isAbandoned ? 'abandoned' : 'cancelled') + '">';
            html += '<div class="execution-icon ' + (isAbandoned ? 'abandoned' : 'cancelled') + '">' + (isAbandoned ? '!' : '✕') + '</div>';
            html += '<div class="execution-name">' + self.escapeHtml(execution.name) + '</div>';
            html += '<div class="execution-meta">' + (isAbandoned ? 'abandoned · ' : '') + '#' + execution.task_id + '</div>';
            html += '</div>';
        });
        html += '</div>';
        this.$cancelledExecutionsDisplay.html(html);
    }

    confirmCancelExecution(executionData) {
        this.executionToCancel = executionData;
        if (executionData.is_running) {
            this.$cancelExecutionModal.fadeIn(200);
        } else {
            this.cancelExecution(executionData);
        }
    }

    confirmCancelExecutionOk() {
        if (this.executionToCancel) {
            this.cancelExecution(this.executionToCancel);
        }
        this.closeCancelExecutionModal();
    }

    cancelExecution(executionData) {
        const self = this;
        const generation = this.activeTabGeneration;

        $.ajax({
            url: this.apiUrl('/cancel_task_execution'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({task_id: executionData.task_id}),
            success: function (response) {
                if (response.status === 'error') {
                    alert('Error cancelling task: ' + response.message);
                    return;
                }

                if (response.status === 'success') {
                    if (response.was_cancelled) {
                        const alreadyCancelled = self.cancelledExecutions.some(exec => exec.task_id === executionData.task_id);
                        if (!alreadyCancelled) {
                            self.cancelledExecutions.push(executionData);
                        }
                    }
                    if (generation === self.activeTabGeneration) {
                        self.loadQueuedExecutions(undefined, generation);
                    }
                } else {
                    alert('Unexpected response from server');
                }
            },
            error: function (xhr, status, error) {
                let errorMessage = error;
                if (xhr.responseJSON && xhr.responseJSON.message) {
                    errorMessage = xhr.responseJSON.message;
                } else if (xhr.responseText) {
                    errorMessage = xhr.responseText;
                }
                alert('Error cancelling task: ' + errorMessage);
            }
        });
    }

    closeCancelExecutionModal() {
        this.$cancelExecutionModal.fadeOut(200);
        this.executionToCancel = null;
    }

    escapeHtml(text) {
        if (typeof text !== 'string') return text;

        const patterns = {
            '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#x27;', '`': '&#x60;'
        };

        return text.replace(/[<>&"'`]/g, match => patterns[match]);
    }

    // ===== Logs Methods =====

    displayLogMessage(message) {
        this.$logContainer.append(new LogMessage(message, this.toolNames).$elem);
    }

    loadToolNames(generation) {
        const self = this;
        return $.ajax({
            url: this.apiUrl('/get_tool_names'),
            type: 'GET',
            success: function (response) {
                if (generation === self.activeTabGeneration) {
                    self.toolNames = response.tool_names || [];
                }
            },
            error: function (xhr, status, error) {
                console.error('Error loading tool names:', error);
            }
        });
    }

    updateTitle(activeProject) {
        if (this.selectedTab === 'intro') {
            document.title = 'Intro – Serena Dashboard';
        } else {
            document.title = activeProject ? `${activeProject} – Serena Dashboard` : 'Serena Dashboard';
        }
    }

    updateLogButtons(hasLogs) {
        this.$saveLogsBtn.prop('disabled', !hasLogs);
        this.$copyLogsBtn.prop('disabled', !hasLogs);
        this.$clearLogsBtn.prop('disabled', !hasLogs);
    }

    saveLogs() {
        const logText = this.$logContainer.text();
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const blob = new Blob([logText], {type: 'text/plain'});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `serena-logs-${timestamp}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        const originalHtml = this.$saveLogsBtn.html();
        const checkmarkSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg><span class="log-action-btn-text">save logs</span>';
        this.$saveLogsBtn.html(checkmarkSvg);
        setTimeout(() => { this.$saveLogsBtn.html(originalHtml); }, 1500);
    }

    copyLogs() {
        const logText = this.$logContainer.text();
        navigator.clipboard.writeText(logText).then(() => {
            const originalHtml = this.$copyLogsBtn.html();
            const checkmarkSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg><span class="log-action-btn-text">copy logs</span>';
            this.$copyLogsBtn.html(checkmarkSvg);
            setTimeout(() => { this.$copyLogsBtn.html(originalHtml); }, 1500);
        }).catch(err => {
            console.error('Failed to copy logs:', err);
        });
    }

    clearLogs() {
        const self = this;
        const generation = this.activeTabGeneration;
        $.ajax({
            url: this.apiUrl('/clear_logs'),
            type: 'POST',
            success: function () {
                if (generation !== self.activeTabGeneration) return;
                self.$logContainer.empty();
                self.currentMaxIdx = -1;
                self.updateLogButtons(false);

                const originalHtml = self.$clearLogsBtn.html();
                const checkmarkSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg><span class="log-action-btn-text">clear logs</span>';
                self.$clearLogsBtn.html(checkmarkSvg);
                setTimeout(() => { self.$clearLogsBtn.html(originalHtml); }, 1500);
            },
            error: function (xhr, status, error) {
                console.error('Failed to clear logs:', error);
            }
        });
    }

    loadLogs() {
        const self = this;
        const generation = this.activeTabGeneration;
        self.$errorContainer.empty();

        $.ajax({
            url: this.apiUrl('/get_log_messages'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({start_idx: 0}),
            success: function (response) {
                if (generation !== self.activeTabGeneration) return;
                self.$logContainer.empty();
                self.currentMaxIdx = response.max_idx || -1;

                if (response.messages && response.messages.length > 0) {
                    response.messages.forEach(message => self.displayLogMessage(message));
                    const logContainer = $('#log-container')[0];
                    logContainer.scrollTop = logContainer.scrollHeight;
                } else {
                    $('#log-container').html('<div class="loading">No log messages found.</div>');
                }

                self.updateLogButtons(response.messages && response.messages.length > 0);
                self.updateTitle(response.active_project);
                self.startPeriodicPolling();
            },
            error: function (xhr, status, error) {
                if (generation !== self.activeTabGeneration) return;
                console.error('Error loading logs:', error);
                self.$errorContainer.html('<div class="error-message">Error loading logs: ' + (xhr.responseJSON ? xhr.responseJSON.detail : error) + '</div>');
            }
        });
    }

    pollForNewLogs() {
        const self = this;
        const generation = this.activeTabGeneration;
        $.ajax({
            url: this.apiUrl('/get_log_messages'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({start_idx: self.currentMaxIdx + 1}),
            success: function (response) {
                if (generation !== self.activeTabGeneration) return;
                if (response.messages && response.messages.length > 0) {
                    let wasAtBottom = false;
                    const logContainer = $('#log-container')[0];
                    if (logContainer.scrollHeight > 0) {
                        wasAtBottom = (logContainer.scrollTop + logContainer.clientHeight) >= (logContainer.scrollHeight - 10);
                    }

                    if (self.$logContainer.children('.loading').length > 0) {
                        self.$logContainer.empty();
                    }

                    response.messages.forEach(message => self.displayLogMessage(message));
                    self.currentMaxIdx = response.max_idx || self.currentMaxIdx;
                    self.updateLogButtons(true);

                    if (wasAtBottom) {
                        logContainer.scrollTop = logContainer.scrollHeight;
                    }
                } else {
                    self.currentMaxIdx = response.max_idx || self.currentMaxIdx;
                }

                self.updateTitle(response.active_project);
            }
        });
    }

    startPeriodicPolling() {
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
        }
        this.pollInterval = setInterval(this.pollForNewLogs.bind(this), 1000);
    }

    // ===== Stats Methods =====

    loadStats() {
        const self = this;
        const generation = this.activeTabGeneration;
        $.when(
            $.ajax({url: this.apiUrl('/get_tool_stats'), type: 'GET'}),
            $.ajax({url: this.apiUrl('/get_token_count_estimator_name'), type: 'GET'})
        ).done(function (statsResp, estimatorResp) {
            if (generation !== self.activeTabGeneration) return;
            const stats = statsResp[0].stats;
            const tokenCountEstimatorName = estimatorResp[0].token_count_estimator_name;
            self.displayStats(stats, tokenCountEstimatorName);
        }).fail(function () {
            console.error('Error loading stats or estimator name');
        });
    }

    clearStats() {
        const self = this;
        const generation = this.activeTabGeneration;
        $.ajax({
            url: this.apiUrl('/clear_tool_stats'),
            type: 'POST',
            success: function () {
                if (generation === self.activeTabGeneration) {
                    self.loadStats();
                }
            },
            error: function (xhr, status, error) {
                console.error('Error clearing stats:', error);
            }
        });
    }

    displayStats(stats, tokenCountEstimatorName) {
        const names = Object.keys(stats);
        if (names.length === 0) {
            $('#stats-summary').hide();
            $('#estimator-name').hide();
            $('.charts-container').hide();
            $('#no-stats-message').show();
            return;
        } else {
            $('#estimator-name').show();
            $('#stats-summary').show();
            $('.charts-container').show();
            $('#no-stats-message').hide();
        }

        $('#estimator-name').html(`<strong>Token count estimator:</strong> ${this.escapeHtml(tokenCountEstimatorName)}`);

        const counts = names.map(n => stats[n].num_times_called);
        const inputTokens = names.map(n => stats[n].input_tokens);
        const outputTokens = names.map(n => stats[n].output_tokens);

        const totalCalls = counts.reduce((sum, count) => sum + count, 0);
        const totalInputTokens = inputTokens.reduce((sum, tokens) => sum + tokens, 0);
        const totalOutputTokens = outputTokens.reduce((sum, tokens) => sum + tokens, 0);

        const colors = this.generateColors(names.length);

        const countCtx = document.getElementById('count-chart');
        const tokensCtx = document.getElementById('tokens-chart');
        const inputCtx = document.getElementById('input-chart');
        const outputCtx = document.getElementById('output-chart');

        this.destroyCharts();
        this.updateSummaryTable(totalCalls, totalInputTokens, totalOutputTokens);
        Chart.register(ChartDataLabels);

        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const textColor = isDark ? '#ffffff' : '#000000';
        const gridColor = isDark ? '#444' : '#ddd';

        this.countChart = new Chart(countCtx, {
            type: 'pie',
            data: {labels: names, datasets: [{data: counts, backgroundColor: colors}]},
            options: {
                plugins: {
                    legend: {display: true, labels: {color: textColor}},
                    datalabels: {display: true, color: 'white', font: {weight: 'bold'}, formatter: value => value}
                }
            }
        });

        this.inputChart = new Chart(inputCtx, {
            type: 'pie',
            data: {labels: names, datasets: [{data: inputTokens, backgroundColor: colors}]},
            options: {
                plugins: {
                    legend: {display: true, labels: {color: textColor}},
                    datalabels: {display: true, color: 'white', font: {weight: 'bold'}, formatter: value => value}
                }
            }
        });

        this.outputChart = new Chart(outputCtx, {
            type: 'pie',
            data: {labels: names, datasets: [{data: outputTokens, backgroundColor: colors}]},
            options: {
                plugins: {
                    legend: {display: true, labels: {color: textColor}},
                    datalabels: {display: true, color: 'white', font: {weight: 'bold'}, formatter: value => value}
                }
            }
        });

        this.tokensChart = new Chart(tokensCtx, {
            type: 'bar',
            data: {
                labels: names,
                datasets: [
                    {
                        label: 'Input Tokens',
                        data: inputTokens,
                        backgroundColor: colors.map(color => color + '80'),
                        borderColor: colors,
                        borderWidth: 2,
                        borderSkipped: false,
                        yAxisID: 'y'
                    },
                    {
                        label: 'Output Tokens',
                        data: outputTokens,
                        backgroundColor: colors,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                plugins: {legend: {labels: {color: textColor}}},
                scales: {
                    x: {ticks: {color: textColor}, grid: {color: gridColor}},
                    y: {
                        type: 'linear', display: true, position: 'left', beginAtZero: true,
                        title: {display: true, text: 'Input Tokens', color: textColor},
                        ticks: {color: textColor}, grid: {color: gridColor}
                    },
                    y1: {
                        type: 'linear', display: true, position: 'right', beginAtZero: true,
                        title: {display: true, text: 'Output Tokens', color: textColor},
                        ticks: {color: textColor}, grid: {drawOnChartArea: false, color: gridColor}
                    }
                }
            }
        });
    }

    generateColors(count) {
        const colors = ['#FF6384', '#36A2EB', '#FFCE56', '#4BC0C0', '#9966FF', '#FF9F40', '#FF6384', '#C9CBCF', '#4BC0C0', '#FF6384'];
        return Array.from({length: count}, (_, i) => colors[i % colors.length]);
    }

    updateSummaryTable(totalCalls, totalInputTokens, totalOutputTokens) {
        const tableHtml = `
            <table class="stats-summary">
                <tr><th>Metric</th><th>Total</th></tr>
                <tr><td>Tool Calls</td><td>${totalCalls}</td></tr>
                <tr><td>Input Tokens</td><td>${totalInputTokens}</td></tr>
                <tr><td>Output Tokens</td><td>${totalOutputTokens}</td></tr>
                <tr><td>Total Tokens</td><td>${totalInputTokens + totalOutputTokens}</td></tr>
            </table>
        `;
        $('#stats-summary').html(tableHtml);
    }

    // ===== Theme Methods =====

    initializeTheme() {
        const savedTheme = localStorage.getItem('serena-theme');
        if (savedTheme) {
            this.setTheme(savedTheme);
        } else {
            this.detectSystemTheme();
        }
        this.setupSystemThemeListener();
    }

    detectSystemTheme() {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        this.setTheme(prefersDark ? 'dark' : 'light');
    }

    setupSystemThemeListener() {
        const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
        const handleSystemThemeChange = (e) => {
            if (!localStorage.getItem('serena-theme')) {
                this.setTheme(e.matches ? 'dark' : 'light');
            }
        };
        if (mediaQuery.addEventListener) {
            mediaQuery.addEventListener('change', handleSystemThemeChange);
        } else {
            mediaQuery.addListener(handleSystemThemeChange);
        }
    }

    toggleTheme() {
        const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
        const newTheme = currentTheme === 'light' ? 'dark' : 'light';
        localStorage.setItem('serena-theme', newTheme);
        this.setTheme(newTheme);
    }

    setTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        if (theme === 'dark') {
            this.$themeIcon.text('☀️');
            this.$themeText.text('Light');
        } else {
            this.$themeIcon.text('🌙');
            this.$themeText.text('Dark');
        }

        $('.theme-aware-img').each(function () {
            updateThemeAwareImage($(this), theme);
        });

        localStorage.setItem('serena-theme', theme);
        this.updateChartsTheme();
    }

    updateChartsTheme() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const textColor = isDark ? '#ffffff' : '#000000';
        const gridColor = isDark ? '#444' : '#ddd';

        [this.countChart, this.inputChart, this.outputChart].forEach(chart => {
            if (chart && chart.options.plugins) {
                if (chart.options.plugins.legend) {
                    chart.options.plugins.legend.labels.color = textColor;
                }
                chart.update();
            }
        });

        if (this.tokensChart && this.tokensChart.options.scales) {
            this.tokensChart.options.scales.x.ticks.color = textColor;
            this.tokensChart.options.scales.y.ticks.color = textColor;
            this.tokensChart.options.scales.y1.ticks.color = textColor;
            this.tokensChart.options.scales.x.grid.color = gridColor;
            this.tokensChart.options.scales.y.grid.color = gridColor;
            this.tokensChart.options.scales.y1.grid.color = gridColor;
            this.tokensChart.options.scales.y.title.color = textColor;
            this.tokensChart.options.scales.y1.title.color = textColor;
            if (this.tokensChart.options.plugins && this.tokensChart.options.plugins.legend) {
                this.tokensChart.options.plugins.legend.labels.color = textColor;
            }
            this.tokensChart.update();
        }
    }

    // ===== Language Management Methods =====

    confirmRemoveLanguage(language) {
        this.languageToRemove = language;
        this.$removeLanguageName.text(language);
        this.$removeLanguageModal.fadeIn(200);
    }

    closeRemoveLanguageModal() {
        this.$removeLanguageModal.fadeOut(200);
        this.languageToRemove = null;
    }

    confirmRemoveLanguageOk() {
        if (this.languageToRemove) {
            this.removeLanguage(this.languageToRemove);
            this.closeRemoveLanguageModal();
        }
    }

    removeLanguage(language) {
        const self = this;
        $.ajax({
            url: this.apiUrl('/remove_language'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({language: language}),
            success: function (response) {
                if (response.status === 'success') {
                    self.loadConfigOverview();
                } else {
                    alert('Error removing language ' + language + ': ' + response.message);
                }
            },
            error: function (xhr, status, error) {
                alert('Error removing language: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
            }
        });
    }

    openLanguageModal() {
        this.$modalProjectName.text(this.activeProjectName || 'Unknown');
        this.loadAvailableLanguages();
        this.$addLanguageModal.fadeIn(200);
    }

    closeLanguageModal() {
        this.$addLanguageModal.fadeOut(200);
        this.closeLanguageDropdown();
        this.$modalLanguageSelect.val('');
        this.$modalLanguageOptions.empty();
        this.modalLanguageAvailable = [];
        this.$modalAddBtn.prop('disabled', false).text('Add Language');
    }

    loadAvailableLanguages() {
        const self = this;
        $.ajax({
            url: this.apiUrl('/get_available_languages'),
            type: 'GET',
            success: function (response) {
                const languages = (response.languages || []).slice().sort();
                self.modalLanguageAvailable = languages;
                self.$modalLanguageSelect.val('');

                if (languages.length === 0) {
                    self.$modalLanguageOptions.empty().hide();
                    self.$modalLanguageEmpty.show();
                    self.$modalLanguageSelect.prop('disabled', true).attr('placeholder', 'No languages available');
                    self.$modalAddBtn.prop('disabled', true);
                } else {
                    self.$modalLanguageEmpty.hide();
                    self.$modalLanguageSelect.prop('disabled', false).attr('placeholder', 'Type to filter…');
                    self.renderLanguageOptions('');
                    self.$modalAddBtn.prop('disabled', false);
                }
            },
            error: function (xhr, status, error) {
                console.error('Error loading available languages:', error);
            }
        });
    }

    renderLanguageOptions(filter) {
        const self = this;
        const needle = (filter || '').toLowerCase();
        const matches = this.modalLanguageAvailable.filter(lang => lang.toLowerCase().includes(needle));

        this.$modalLanguageOptions.empty();
        if (matches.length === 0) {
            this.$modalLanguageOptions.append($('<li class="no-match"></li>').text('No matches'));
        } else {
            matches.forEach(function (lang, idx) {
                let label = self.escapeHtml(lang);
                if (needle) {
                    const i = lang.toLowerCase().indexOf(needle);
                    if (i !== -1) {
                        const before = lang.slice(0, i);
                        const hit = lang.slice(i, i + needle.length);
                        const after = lang.slice(i + needle.length);
                        label = $('<span></span>')
                            .append(document.createTextNode(before))
                            .append($('<mark></mark>').text(hit))
                            .append(document.createTextNode(after))
                            .html();
                    }
                }
                const $li = $('<li role="option"></li>')
                    .attr('data-value', lang)
                    .html(label);
                if (idx === 0) {
                    $li.addClass('highlighted');
                }
                $li.on('mousedown', function (e) {
                    e.preventDefault();
                    self.selectLanguage(lang);
                });
                self.$modalLanguageOptions.append($li);
            });
        }
    }

    openLanguageDropdown() {
        if (this.modalLanguageAvailable.length === 0) return;
        this.renderLanguageOptions(this.$modalLanguageSelect.val());
        this.$modalLanguageOptions.show();
        this.$modalLanguageCombobox.addClass('open');
    }

    closeLanguageDropdown() {
        this.$modalLanguageOptions.hide();
        this.$modalLanguageCombobox.removeClass('open');
    }

    selectLanguage(lang) {
        this.$modalLanguageSelect.val(lang);
        this.closeLanguageDropdown();
    }

    moveLanguageHighlight(delta) {
        const $items = this.$modalLanguageOptions.find('li:not(.no-match)');
        if ($items.length === 0) return;
        let idx = $items.index($items.filter('.highlighted'));
        idx = (idx + delta + $items.length) % $items.length;
        $items.removeClass('highlighted');
        const $target = $items.eq(idx).addClass('highlighted');
        const target = $target[0];
        if (target && target.scrollIntoView) {
            target.scrollIntoView({block: 'nearest'});
        }
    }

    bindLanguageCombobox() {
        const self = this;
        this.$modalLanguageSelect
            .off('focus.combobox click.combobox input.combobox keydown.combobox')
            .on('focus.combobox click.combobox', function () { self.openLanguageDropdown(); })
            .on('input.combobox', function () {
                self.renderLanguageOptions(self.$modalLanguageSelect.val());
                self.openLanguageDropdown();
            })
            .on('keydown.combobox', function (e) {
                const key = e.key;
                if (key === 'ArrowDown') {
                    e.preventDefault();
                    if (self.$modalLanguageOptions.is(':visible')) {
                        self.moveLanguageHighlight(1);
                    } else {
                        self.openLanguageDropdown();
                    }
                } else if (key === 'ArrowUp') {
                    e.preventDefault();
                    self.moveLanguageHighlight(-1);
                } else if (key === 'Enter') {
                    const $hl = self.$modalLanguageOptions.find('li.highlighted:not(.no-match)');
                    if ($hl.length) {
                        e.preventDefault();
                        self.selectLanguage($hl.attr('data-value'));
                    }
                } else if (key === 'Escape') {
                    if (self.$modalLanguageOptions.is(':visible')) {
                        e.stopPropagation();
                        self.closeLanguageDropdown();
                    }
                }
            });

        this.$modalLanguageCombobox
            .off('click.caret')
            .on('click.caret', '.combobox-caret', function () {
                self.$modalLanguageSelect.trigger('focus');
                self.openLanguageDropdown();
            });

        $(document).off('mousedown.langCombobox').on('mousedown.langCombobox', function (e) {
            if (!self.$modalLanguageCombobox.is(':visible')) return;
            if (!$.contains(self.$modalLanguageCombobox[0], e.target)) {
                self.closeLanguageDropdown();
            }
        });
    }

    addLanguageFromModal() {
        const typed = (this.$modalLanguageSelect.val() || '').trim();
        const matched = this.modalLanguageAvailable.find(l => l.toLowerCase() === typed.toLowerCase());
        if (!matched) {
            alert(typed
                ? 'Unknown language: ' + typed + '. Pick one from the dropdown.'
                : 'No language selected.');
            return;
        }
        const selectedLanguage = matched;
        const self = this;

        self.closeLanguageModal();
        $('#add-language-btn').hide();
        $('#add-language-spinner').show();
        self.isAddingLanguage = true;

        $.ajax({
            url: this.apiUrl('/add_language'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({language: selectedLanguage}),
            success: function (response) {
                if (response.status !== 'success') {
                    alert('Error adding language ' + selectedLanguage + ': ' + response.message);
                    $('#add-language-btn').show();
                    $('#add-language-spinner').hide();
                }
            },
            error: function (xhr, status, error) {
                alert('Error adding language: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
                $('#add-language-btn').show();
                $('#add-language-spinner').hide();
            },
            complete: function () {
                self.isAddingLanguage = false;
                self.loadConfigOverview();
            }
        });
    }

    // ===== Memory Editing Methods =====

    openEditMemoryModal(memoryName) {
        const self = this;
        this.currentMemoryName = memoryName;
        this.memoryContentDirty = false;
        this.$editMemoryName.text(memoryName);

        $.ajax({
            url: this.apiUrl('/get_memory'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({memory_name: memoryName}),
            success: function (response) {
                if (response.status === 'error') {
                    alert('Error: ' + response.message);
                    return;
                }
                self.originalMemoryContent = response.content;
                self.$editMemoryContent.val(response.content);
                self.memoryContentDirty = false;
                self.$editMemoryModal.fadeIn(200);
            },
            error: function (xhr, status, error) {
                alert('Error loading memory: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
            }
        });
    }

    closeEditMemoryModal() {
        if (this.memoryContentDirty) {
            if (!confirm('You have unsaved changes. Are you sure you want to close?')) {
                return;
            }
        }
        this.$editMemoryModal.fadeOut(200);
        this.currentMemoryName = null;
        this.originalMemoryContent = null;
        this.memoryContentDirty = false;
    }

    trackMemoryChanges() {
        this.memoryContentDirty = (this.$editMemoryContent.val() !== this.originalMemoryContent);
    }

    saveMemoryFromModal() {
        const self = this;
        const memoryName = this.currentMemoryName;
        const content = this.$editMemoryContent.val();

        if (!memoryName) {
            alert('No memory selected');
            return;
        }

        self.$editMemorySaveBtn.prop('disabled', true).text('Saving...');

        $.ajax({
            url: this.apiUrl('/save_memory'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({memory_name: memoryName, content: content}),
            success: function (response) {
                if (response.status === 'success') {
                    self.originalMemoryContent = content;
                    self.memoryContentDirty = false;
                    self.$editMemoryModal.fadeOut(200);
                    self.currentMemoryName = null;
                } else {
                    alert('Error: ' + response.message);
                }
            },
            error: function (xhr, status, error) {
                alert('Error saving memory: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
            },
            complete: function () {
                self.$editMemorySaveBtn.prop('disabled', false).text('Save');
            }
        });
    }

    startMemoryRename() {
        this.$editMemoryName.hide();
        this.$editMemoryRenameBtn.hide();
        this.$editMemoryRenameInput.val(this.currentMemoryName).show().focus().select();
    }

    cancelMemoryRename() {
        this.$editMemoryRenameInput.hide();
        this.$editMemoryName.show();
        this.$editMemoryRenameBtn.show();
    }

    commitMemoryRename() {
        const newName = this.$editMemoryRenameInput.val().trim();
        const oldName = this.currentMemoryName;

        if (!newName || newName === oldName) {
            this.cancelMemoryRename();
            return;
        }

        if (!/^[a-zA-Z0-9_]+(?:\/[a-zA-Z0-9_]+)*$/.test(newName)) {
            alert('Memory name can only contain letters, numbers, underscores, and "/" for subdirectories (e.g., "topic/memory_name")');
            this.$editMemoryRenameInput.focus();
            return;
        }

        const self = this;
        this.$editMemoryRenameInput.prop('disabled', true);

        $.ajax({
            url: this.apiUrl('/rename_memory'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({old_name: oldName, new_name: newName}),
            success: function (response) {
                if (response.status === 'success') {
                    self.currentMemoryName = newName;
                    self.$editMemoryName.text(newName);
                    self.cancelMemoryRename();
                    self.loadConfigOverview();
                } else {
                    alert('Error: ' + response.message);
                    self.$editMemoryRenameInput.focus();
                }
            },
            error: function (xhr, status, error) {
                alert('Error renaming memory: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
                self.$editMemoryRenameInput.focus();
            },
            complete: function () {
                self.$editMemoryRenameInput.prop('disabled', false);
            }
        });
    }

    confirmDeleteMemory(memoryName) {
        this.memoryToDelete = memoryName;
        this.$deleteMemoryName.text(memoryName);
        this.$deleteMemoryModal.fadeIn(200);
    }

    closeDeleteMemoryModal() {
        this.$deleteMemoryModal.fadeOut(200);
        this.memoryToDelete = null;
    }

    confirmDeleteMemoryOk() {
        if (this.memoryToDelete) {
            this.deleteMemory(this.memoryToDelete);
            this.closeDeleteMemoryModal();
        }
    }

    deleteMemory(memoryName) {
        const self = this;
        $.ajax({
            url: this.apiUrl('/delete_memory'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({memory_name: memoryName}),
            success: function (response) {
                if (response.status === 'success') {
                    self.loadConfigOverview();
                } else {
                    alert('Error: ' + response.message);
                }
            },
            error: function (xhr, status, error) {
                alert('Error deleting memory: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
            }
        });
    }

    openCreateMemoryModal() {
        this.$createMemoryProjectName.text(this.activeProjectName || 'Unknown');
        this.$createMemoryNameInput.val('');
        this.$createMemoryModal.fadeIn(200);
        setTimeout(() => {
            this.$createMemoryNameInput.focus();
        }, 250);
    }

    closeCreateMemoryModal() {
        this.$createMemoryModal.fadeOut(200);
        this.$createMemoryNameInput.val('');
        this.$createMemoryCreateBtn.prop('disabled', false).text('Create');
    }

    createMemoryFromModal() {
        const memoryName = this.$createMemoryNameInput.val().trim();
        if (!memoryName) {
            alert('Please enter a memory name');
            return;
        }

        if (!/^[a-zA-Z0-9_]+(?:\/[a-zA-Z0-9_]+)*$/.test(memoryName)) {
            alert('Memory name can only contain letters, numbers, underscores, and "/" for subdirectories (e.g., "topic/memory_name")');
            return;
        }

        const self = this;
        self.$createMemoryCreateBtn.prop('disabled', true).text('Creating...');

        $.ajax({
            url: this.apiUrl('/save_memory'),
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({memory_name: memoryName, content: ''}),
            success: function (response) {
                if (response.status === 'success') {
                    self.closeCreateMemoryModal();
                    self.loadConfigOverview();
                    setTimeout(() => {
                        self.openEditMemoryModal(memoryName);
                    }, 500);
                } else {
                    alert('Error: ' + response.message);
                    self.$createMemoryCreateBtn.prop('disabled', false).text('Create');
                }
            },
            error: function (xhr, status, error) {
                alert('Error creating memory: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
                self.$createMemoryCreateBtn.prop('disabled', false).text('Create');
            }
        });
    }

    // ===== News Methods =====

    loadNews() {
        const url = this.globalApiUrl('/fetch_unread_news');
        if (!url) {
            this.unreadNewsCount = 0;
            this.updateIntroUnreadDot();
            this.$newsDisplay.html('<div class="news-no-items">Connect a Serena server to check for news.</div>');
            return;
        }

        const self = this;
        $.ajax({
            url: url,
            type: 'GET',
            success: function (response) {
                if (response.status === 'success' && response.news && Object.keys(response.news).length > 0) {
                    const newsIds = Object.keys(response.news);
                    self.displayNews(newsIds, response.news);
                } else {
                    self.displayNews([], {});
                }
            },
            error: function (xhr, status, error) {
                console.error('Error loading news:', error);
                self.unreadNewsCount = 0;
                self.updateIntroUnreadDot();
                self.$newsDisplay.html('<div class="news-no-items">No unread news available.</div>');
            }
        });
    }

    displayNews(newsIds, newsData) {
        const self = this;
        newsIds.sort((a, b) => b - a);
        this.unreadNewsCount = newsIds.length;
        this.updateIntroUnreadDot();

        this.$newsSection.show();
        this.$newsDisplay.empty();

        if (newsIds.length === 0) {
            this.$newsDisplay.html('<div class="news-no-items">You\'re all caught up — no unread news.</div>');
            return;
        }

        newsIds.forEach(function (newsId) {
            const html = newsData[String(newsId)];
            if (!html) return;

            const $newsContainer = $('<div class="news-container">').attr('data-news-id', newsId);
            const $newsContent = $(html);
            const $markRead = $('<div class="news-mark-read">');
            const $button = $('<button class="news-mark-read-btn">').attr('data-news-id', newsId).text('Mark as read');

            $markRead.append($button);
            $newsContent.append($markRead);
            $newsContainer.append($newsContent);
            self.$newsDisplay.append($newsContainer);

            $button.on('click', function () {
                const btn = $(this);
                btn.prop('disabled', true).text('Marking...');
                self.markNewsAsRead(newsId);
            });
        });
    }

    markNewsAsRead(newsId) {
        const url = this.globalApiUrl('/mark_news_snippet_as_read');
        if (!url) return;
        const self = this;
        $.ajax({
            url: url,
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({news_snippet_id: newsId}),
            success: function (response) {
                if (response.status === 'success') {
                    self.loadNews();
                } else {
                    console.error('Error marking news as read:', response.message);
                }
            },
            error: function (xhr, status, error) {
                console.error('Error marking news as read:', error);
            }
        });
    }

    // ===== Serena Config Editing Methods =====

    openEditSerenaConfigModal() {
        const url = this.globalApiUrl('/get_serena_config');
        if (!url) {
            alert('No active Serena server is available.');
            return;
        }
        const self = this;
        this.serenaConfigContentDirty = false;

        $.ajax({
            url: url,
            type: 'GET',
            success: function (response) {
                if (response.status === 'error') {
                    alert('Error: ' + response.message);
                    return;
                }
                self.originalSerenaConfigContent = response.content;
                self.$editSerenaConfigContent.val(response.content);
                self.serenaConfigContentDirty = false;
                self.$editSerenaConfigModal.fadeIn(200);
            },
            error: function (xhr, status, error) {
                alert('Error loading serena config: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
            }
        });

        this.$editSerenaConfigContent.off('input').on('input', function () {
            const currentContent = self.$editSerenaConfigContent.val();
            self.serenaConfigContentDirty = (currentContent !== self.originalSerenaConfigContent);
        });
    }

    closeEditSerenaConfigModal() {
        if (this.serenaConfigContentDirty) {
            if (!confirm('You have unsaved changes. Are you sure you want to close?')) {
                return;
            }
        }
        this.$editSerenaConfigModal.fadeOut(200);
        this.originalSerenaConfigContent = null;
        this.serenaConfigContentDirty = false;
    }

    saveSerenaConfigFromModal() {
        const url = this.globalApiUrl('/save_serena_config');
        if (!url) return;
        const self = this;
        const content = this.$editSerenaConfigContent.val();

        self.$editSerenaConfigSaveBtn.prop('disabled', true).text('Saving...');

        $.ajax({
            url: url,
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({content: content}),
            success: function (response) {
                if (response.status === 'success') {
                    self.originalSerenaConfigContent = content;
                    self.serenaConfigContentDirty = false;
                    self.$editSerenaConfigModal.fadeOut(200);
                    alert('Configuration saved successfully. Please restart Serena for changes to take effect.');
                } else {
                    alert('Error: ' + response.message);
                }
            },
            error: function (xhr, status, error) {
                alert('Error saving serena config: ' + (xhr.responseJSON ? xhr.responseJSON.message : error));
            },
            complete: function () {
                self.$editSerenaConfigSaveBtn.prop('disabled', false).text('Save');
            }
        });
    }

    // ===== Shutdown Method =====

    sendShutdownRequest(inst) {
        const base = inst && inst.api_base ? inst.api_base : '';
        return $.ajax({
            url: base + '/shutdown',
            type: 'PUT',
            contentType: 'application/json'
        });
    }

    shutdown() {
        if (typeof this.selectedTab !== 'number') {
            return;
        }
        const inst = this.getSelectedInstance();
        const targetLabel = this.activeProjectName || 'this Serena server';
        const self = this;

        if (confirm(`This will shut down the Serena server for ${targetLabel}.`)) {
            this.sendShutdownRequest(inst);
            this.$projectStatusPill.text('Shutting down...');
            if (this.hubMode === 'hub') {
                setTimeout(() => {
                    self.pollInstances();
                }, 400);
            } else {
                this.$errorContainer.html('<div class="error-message">Shutting down ...</div>');
                setTimeout(() => {
                    window.close();
                }, 1000);
            }
        }
    }

    shutdownInstance(port) {
        const inst = this.instances.find(i => i.port === port);
        if (!inst) {
            return;
        }
        const label = inst.project || `SerenaAgent (port ${port})`;
        if (!confirm(`This will shut down ${label}.`)) {
            return;
        }
        const self = this;
        this.sendShutdownRequest(inst);
        if (this.hubMode === 'hub') {
            setTimeout(() => {
                self.pollInstances();
            }, 400);
        }
    }

    shutdownAllIdleInstances() {
        const {idleUnassignedInstances} = this.partitionInstances(this.instances);
        if (idleUnassignedInstances.length === 0) {
            return;
        }
        if (!confirm(`This will shut down all ${idleUnassignedInstances.length} idle unassigned Serena agents.`)) {
            return;
        }
        const self = this;
        idleUnassignedInstances.forEach(inst => {
            this.sendShutdownRequest(inst);
        });
        this.hideIdleAgentsPopover();
        if (this.hubMode === 'hub') {
            setTimeout(() => {
                self.pollInstances();
            }, 400);
        }
    }
}
