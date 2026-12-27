# Every form

Prose with `code`, `a \| b`, `` a`b ``, **bold**, *it*, ~~gone~~, "quotes" -- and --- dashes... <kbd>S</kbd>
H<sub>2</sub>O &amp; &lt;b&gt; oce:canon1 at 12:30\
a break  
and <code>raw *code*</code>, a <b title="a&quot;b">raw **word**</b>.

## A heading with `code` & <i>more</i>

### Same

#### Same

<h2 id="raw-heading">A raw heading</h2>

<h3>One without an address</h3>

[First](first.md) and [its place][place], <https://example.org/a?b=1&c=2>, https://example.org/auto

[place]: https://example.org/place "A title"

```
no language

  x
```

```sh title="A title" {2}
# Comment
ls -la | grep "x" # y
```

```diff
+ a
- b
```

```rust
fn a() {
	let x = 1;

}
```

    indented <b>

    second

1. one

   a paragraph

   ```sh
   in a list
   ```
2. two
   - nested
     - deeper

7. seven

- [x] done
- [ ] open

- loose

- loose too

> quote
>
> > `inner`

| Left | Centre | Right | None |
| :-- | :-: | --: | --- |
| `a\|b` | **b** | [x](https://example.org/a?b=1&c=2) | |
| short |

***

A note[^1], again[^1], and a long one[^long].

[^1]: The note.
[^long]: First

    second `x`

    ```sh
    ls
    ```

<details open>
<summary>More <code>x</code></summary>

In *it*:

### A heading inside

```js
let a = 1; // x
```

</details>

<div>

- **a**

<p>raw <em>text</em> &nbsp; &copy;</p>

</div>

<pre>raw <b>b</b>
  two</pre>

<pre><code class="language-sh">echo &lt;a&gt; <!-- x -->
</code></pre>

<dl><dt>a</dt><dd>b</dd></dl>

<table>
<tr><th scope="row">a</th><td colspan="2">b<br>c</td></tr>
</table>

<!-- A comment -->

<p title="a&quot;b" lang="de">x</p>

<svg viewBox="0 0 9 9" role="img" aria-label="A"><defs><marker id="m" markerWidth="3" refX="1" orient="auto"><path d="M0 0"/></marker></defs><g class="wire" stroke-width="2"><path d="M0 0L9 9" marker-end="url(#m)"/><text x="1" text-anchor="middle">a<tspan x="1">b</tspan></text></g></svg>

- A list that HTML ends

  </li></ul><h2>Not a heading of Markdown</h2>

The end
