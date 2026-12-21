<?php
/**
 * Plugin Name: Orgiast X-0074 Anchor IDs & Plain Text
 * Description: 見出し(h2/h3)への安定した id 付与と、AI クローラー向け平文版(?format=text / /plain/)の配信。
 * Version: 1.0.0
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Author: Orgiast
 * License: GPL-2.0-or-later
 *
 * 設置方法: wp-content/mu-plugins/x0074-anchor-plain.php に置く（自動で有効化される）。
 * テーマの functions.php に貼る場合は wp-content/themes/<child>/functions.php の
 * 先頭で require_once するか、Code Snippets プラグインに本文のみ貼る。
 */

if (!defined('ABSPATH')) {
    exit;
}

if (class_exists('Orgiast_X0074_Anchor_Plain')) {
    return;
}

final class Orgiast_X0074_Anchor_Plain
{
    const VERSION = '1.0.0';

    /**
     * 主要ページの見出し → 明示 id（英語スラッグ）。
     * ここに無い見出しは日本語のままスラッグ化する（HTML5 の id は日本語可）。
     */
    private static $slug_map = array(
        '会社概要'         => 'company-overview',
        '会社情報'         => 'company-info',
        'サービス'         => 'services',
        '事業内容'         => 'services',
        '施工事例'         => 'case-studies',
        '実績'             => 'case-studies',
        'よくある質問'     => 'faq',
        'FAQ'              => 'faq',
        'お問い合わせ'     => 'contact',
        '展示会ブース制作' => 'booth-production',
        '展示会ブース'     => 'booth-production',
        '社内イベント'     => 'event-production',
        '制作の流れ'       => 'flow',
        'ご依頼の流れ'     => 'flow',
        '料金'             => 'pricing',
        '料金・費用'       => 'pricing',
        '価格'             => 'pricing',
        '対応エリア'       => 'service-area',
        '全国拠点'         => 'offices',
        'アクセス'         => 'access',
        '私たちについて'   => 'about-us',
        '代表挨拶'         => 'message',
    );

    public static function boot()
    {
        add_filter('the_content', array(__CLASS__, 'add_heading_ids'), 20);
        add_action('wp_head', array(__CLASS__, 'print_head'), 5);
        add_action('wp_enqueue_scripts', array(__CLASS__, 'print_styles'));
        add_action('template_redirect', array(__CLASS__, 'maybe_render_plain'), 0);
        add_shortcode('x0074_toc', array(__CLASS__, 'render_toc'));
    }

    /* ---------------------------------------------------------------
     * 1. 見出しへの id 付与 + 個別アンカーリンク
     * ------------------------------------------------------------- */

    public static function add_heading_ids($content)
    {
        if ($content === '' || is_feed()) {
            return $content;
        }

        $used = array();

        return preg_replace_callback(
            '#<h([23])([^>]*)>(.*?)</h\1>#is',
            static function ($m) use (&$used) {
                $level = $m[1];
                $attrs = $m[2];
                $inner = $m[3];

                // 既存の id は尊重する（重複だけ登録）
                if (preg_match('/\sid\s*=\s*["\']([^"\']+)["\']/i', $attrs, $idm)) {
                    $used[$idm[1]] = true;
                    return $m[0];
                }

                $text = self::plain_text($inner);
                if ($text === '') {
                    return $m[0];
                }

                $slug = self::unique_slug(self::slugify($text), $used);
                $href = '#' . rawurlencode($slug);

                return sprintf(
                    '<h%s%s id="%s">%s<a class="x0074-anchor" href="%s" aria-label="%s">#</a></h%s>',
                    $level,
                    $attrs,
                    esc_attr($slug),
                    $inner,
                    esc_attr($href),
                    esc_attr($text . ' へのリンク'),
                    $level
                );
            },
            $content
        );
    }

    /** [x0074_toc] ショートコード: 現在の投稿の h2/h3 から目次を作る。 */
    public static function render_toc($atts = array())
    {
        $post = get_post();
        if (!$post instanceof WP_Post) {
            return '';
        }

        $raw = strip_shortcodes($post->post_content);
        if (!preg_match_all('#<h([23])[^>]*>(.*?)</h\1>#is', $raw, $matches, PREG_SET_ORDER)) {
            return '';
        }

        $used = array();
        $items = array();
        foreach ($matches as $m) {
            if (preg_match('/\sid\s*=\s*["\']([^"\']+)["\']/i', $m[0], $idm)) {
                $slug = self::unique_slug($idm[1], $used);
            } else {
                $text_for_slug = self::plain_text($m[2]);
                if ($text_for_slug === '') {
                    continue;
                }
                $slug = self::unique_slug(self::slugify($text_for_slug), $used);
            }

            $label = self::plain_text($m[2]);
            if ($label === '') {
                $label = $slug;
            }

            $items[] = sprintf(
                '<li class="x0074-toc-h%s"><a href="#%s">%s</a></li>',
                esc_attr($m[1]),
                esc_attr(rawurlencode($slug)),
                esc_html($label)
            );
        }

        if (!$items) {
            return '';
        }

        return '<nav class="x0074-toc" aria-label="目次"><p class="x0074-toc-title">目次</p><ol>'
            . implode('', $items)
            . '</ol></nav>';
    }

    /* ---------------------------------------------------------------
     * 2. 平文版 (?format=text と /plain/)
     * ------------------------------------------------------------- */

    public static function maybe_render_plain()
    {
        if (is_admin() || is_feed()) {
            return;
        }

        $path = (string) parse_url(isset($_SERVER['REQUEST_URI']) ? wp_unslash($_SERVER['REQUEST_URI']) : '', PHP_URL_PATH);
        $via_path = (bool) preg_match('#/plain/?$#', $path);
        $via_query = isset($_GET['format']) && wp_unslash($_GET['format']) === 'text';

        if (!$via_path && !$via_query) {
            return;
        }

        $post = null;

        if ($via_path) {
            $base = preg_replace('#/plain/?$#', '/', $path);
            $id = url_to_postid(home_url($base));
            if ($id) {
                $post = get_post($id);
            }
        }

        if (!$post && is_singular()) {
            $post = get_queried_object();
        }

        if (!$post instanceof WP_Post || !in_array($post->post_status, array('publish', 'inherit'), true)) {
            status_header(404);
            nocache_headers();
            header('Content-Type: text/plain; charset=UTF-8');
            echo "404 Not Found\n";
            exit;
        }

        if (!empty($post->post_password) && post_password_required($post)) {
            status_header(403);
            nocache_headers();
            header('Content-Type: text/plain; charset=UTF-8');
            echo "403 Forbidden\n";
            exit;
        }

        status_header(200);
        nocache_headers();
        header('Content-Type: text/plain; charset=UTF-8');
        // Google には重複コンテンツとして無視させる。AI クローラーは本文を読める。
        header('X-Robots-Tag: noindex, follow', true);
        header('Vary: Accept', false);

        echo self::build_plain_document($post);
        exit;
    }

    /** 投稿 1 件をプレーンテキスト文書にする。 */
    private static function build_plain_document(WP_Post $post)
    {
        // 本文（ショートコード展開と the_content フィルター適用後）
        $html = apply_filters('the_content', $post->post_content);
        $body = self::html_to_text($html);

        $lines = array();
        $lines[] = '# ' . self::plain_text(get_the_title($post));
        $lines[] = '';
        $lines[] = 'URL: ' . get_permalink($post);
        $lines[] = '更新日: ' . get_post_modified_time('Y-m-d', false, $post);
        $excerpt = has_excerpt($post) ? $post->post_excerpt : '';
        if ($excerpt !== '') {
            $lines[] = '概要: ' . self::plain_text($excerpt);
        }
        $lines[] = 'この文書は HTML ページの平文版です（AI・テキストブラウザ向け）。HTML 版: ' . get_permalink($post);
        $lines[] = '';
        $lines[] = '---';
        $lines[] = '';
        $lines[] = trim($body);

        return implode("\n", $lines) . "\n";
    }

    /** HTML を読みやすいプレーンテキストへ変換する。 */
    private static function html_to_text($html)
    {
        $html = (string) $html;

        // 不要ブロックを除去
        $html = preg_replace('#<(script|style|noscript|svg|iframe)\b.*?</\1>#is', '', $html);
        $html = preg_replace('#<!--.*?-->#s', '', $html);

        // 見出し → Markdown 風
        $html = preg_replace_callback(
            '#<h([1-6])[^>]*>(.*?)</h\1>#is',
            static function ($m) {
                $t = self::plain_text($m[2]);
                return "\n\n" . str_repeat('#', (int) $m[1]) . ' ' . $t . "\n\n";
            },
            $html
        );

        // 表・リスト・段落
        $html = preg_replace('#<li[^>]*>#i', "\n- ", $html);
        $html = preg_replace('#</t[dh]>#i', ' | ', $html);
        $html = preg_replace('#</tr>#i', "\n", $html);
        $html = preg_replace('#<br\s*/?>#i', "\n", $html);
        $html = preg_replace('#</(p|div|section|article|blockquote|dt|dd|figcaption|table|ul|ol)>#i', "\n", $html);

        // 画像は alt を残す
        $html = preg_replace_callback(
            '#<img[^>]*>#i',
            static function ($m) {
                if (preg_match('/\balt\s*=\s*["\']([^"\']*)["\']/i', $m[0], $am) && trim($am[1]) !== '') {
                    return '[画像: ' . $am[1] . ']';
                }
                return '';
            },
            $html
        );

        // リンクは「テキスト (URL)」に
        $html = preg_replace_callback(
            '#<a[^>]*href\s*=\s*["\']([^"\']+)["\'][^>]*>(.*?)</a>#is',
            static function ($m) {
                $label = self::plain_text($m[2]);
                $href = $m[1];
                if ($label === '') {
                    return $href;
                }
                if (strpos($label, $href) !== false) {
                    return $label;
                }
                return $label . ' (' . $href . ')';
            },
            $html
        );

        $text = wp_strip_all_tags($html);
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = str_replace("\xC2\xA0", ' ', $text); // nbsp
        $text = preg_replace('/[ \t\x{3000}]+/u', ' ', $text);
        $text = preg_replace('/ *\n */u', "\n", $text);
        $text = preg_replace('/\n{3,}/u', "\n\n", $text);

        return trim($text);
    }

    /* ---------------------------------------------------------------
     * 3. 発見用の link rel=alternate と最小 CSS
     * ------------------------------------------------------------- */

    public static function print_head()
    {
        if (!is_singular()) {
            return;
        }

        $url = add_query_arg('format', 'text', get_permalink());
        $title = get_the_title() . '（プレーンテキスト版）';

        printf(
            '<link rel="alternate" type="text/plain" href="%s" title="%s" />' . "\n",
            esc_url($url),
            esc_attr($title)
        );
    }

    public static function print_styles()
    {
        if (is_admin()) {
            return;
        }

        $css = 'h2[id],h3[id]{scroll-margin-top:90px}'
            . 'a.x0074-anchor{margin-left:.4em;font-size:.75em;text-decoration:none;opacity:.35}'
            . 'a.x0074-anchor:hover,a.x0074-anchor:focus{opacity:1}'
            . '.x0074-toc{border:1px solid #ddd;border-radius:4px;padding:1em 1.5em;margin:1.5em 0}'
            . '.x0074-toc-title{font-weight:bold;margin:0 0 .5em}'
            . '.x0074-toc ol{margin:0;padding-left:1.2em}'
            . '.x0074-toc-h3{margin-left:1.2em}';

        wp_register_style('x0074-anchor-plain', false, array(), self::VERSION);
        wp_enqueue_style('x0074-anchor-plain');
        wp_add_inline_style('x0074-anchor-plain', $css);
    }

    /* ---------------------------------------------------------------
     * 4. ヘルパー
     * ------------------------------------------------------------- */

    /** 見出しテキストのスラッグ化。日本語はそのまま残す（HTML5 の id は日本語可）。 */
    private static function slugify($text)
    {
        $text = self::plain_text($text);
        if (isset(self::$slug_map[$text])) {
            return self::$slug_map[$text];
        }

        $s = function_exists('mb_strtolower') ? mb_strtolower($text, 'UTF-8') : strtolower($text);
        $s = preg_replace('#[\s\x{3000}]+#u', '-', $s);
        $s = preg_replace('#[^\p{L}\p{N}_-]+#u', '-', $s);
        $s = preg_replace('#-{2,}#u', '-', $s);
        $s = trim((string) $s, '-');

        if ($s === '') {
            $s = 'section';
        }

        if (function_exists('mb_strlen') && mb_strlen($s, 'UTF-8') > 80) {
            $s = mb_substr($s, 0, 80, 'UTF-8');
            $s = trim($s, '-');
        }

        return $s;
    }

    private static function unique_slug($slug, array &$used)
    {
        if (!isset($used[$slug])) {
            $used[$slug] = true;
            return $slug;
        }

        $i = 2;
        while (isset($used[$slug . '-' . $i])) {
            $i++;
        }
        $slug = $slug . '-' . $i;
        $used[$slug] = true;

        return $slug;
    }

    /** タグを除いた見出しテキスト。 */
    private static function plain_text($html)
    {
        $t = wp_strip_all_tags((string) $html);
        $t = html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $t = preg_replace('#[\s\x{3000}]+#u', ' ', $t);

        return trim((string) $t);
    }
}

Orgiast_X0074_Anchor_Plain::boot();
