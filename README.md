# P4 Code extensions

Small extensions that change how websites look and work, made with [P4 Code](https://p4.ccly.dev) and shared by the people who built them.

> The marketplace arrives with the next release of P4 Code for Chrome.

## Use one

Open **Marketplace** on P4 Code's full page in Chrome. You see each extension before and with its changes, try it on sample data, and read its code before you install it.

Someone sent you a link to this repository? Open it in Chrome, then open the P4 Code side panel and choose **View**.

## Share yours

1. In P4 Code, open **Marketplace**, then **Your page**, and choose **Submit** beside your extension.
2. P4 Code checks it, takes its pictures and saves a zip file.
3. Drop the zip file into the form that opens here.

A bot runs the same checks again. Then a person reads the code. Every new version goes through the same steps.

An extension is listed when it:

- does what its description says, and nothing else
- asks only for the sites and permissions it needs
- has readable code: nothing minified, and nothing downloaded and run later
- has a demo with made-up data
- keeps people's data on their computer, or says clearly where it goes

To take yours down, open an issue.

## For maintainers

- **Approve:** read the changes the bot links to, then comment the `/approve` line it gives you. It lists exactly that version. If the author sends a new zip in between, the line stops working.
- **Reject:** comment `/reject` and the reason.
- **Remove:** run the **Remove an extension** workflow. P4 Code switches the extension off for everyone who installed it, and shows them your reason.

`main` holds the reviewed files. A workflow turns them into the `catalog` branch, which P4 Code reads. `tools/rules.mjs` is built from the P4 Code app, so both check submissions the same way; don't edit it here.

Run the tests with `node --test tools/*.test.mjs`.

## License

[MIT](./LICENSE). Each extension belongs to its author, who shares it under the same license.
