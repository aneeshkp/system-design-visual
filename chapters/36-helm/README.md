# Helm charts

## In one minute

Helm is a package manager for Kubernetes. A **chart** is a folder of templated YAML plus default values; you install it with your own values to get a **release**, and Helm records every install, upgrade and rollback as a numbered revision. The same chart can deploy a small dev setup or a large production one just by changing values. It saves copy-pasting YAML across environments, at the price of a templating language that can get hard to read.

## How it works

These steps match the animation on the site.

1. A chart is a folder: `Chart.yaml` (metadata), `values.yaml` (defaults) and `templates/` (Go templates, with shared snippets in `_helpers.tpl`).
2. You add environment overrides. Values merge in order: chart defaults, then each `-f` file left to right, then `--set` flags. The last one wins.
3. Helm merges the values and renders the templates into plain Kubernetes YAML (`helm template` shows this without touching the cluster).
4. `helm install` applies the manifests and records release revision 1 as a Secret in the release namespace (`sh.helm.release.v1.<name>.v1`).
5. `helm upgrade` creates revision 2. If it breaks, `helm rollback <release> 1` re-applies revision 1's manifests as a new revision 3.

## Key terms

- **Chart:** the package. `apiVersion: v2` for Helm 3+. Has a `version` (the chart's) and `appVersion` (the app's).
- **Release:** an installed instance of a chart, with a name and namespace. One chart can be installed many times.
- **Revision:** each install, upgrade or rollback of a release; `helm history` lists them.
- **Values:** the inputs. `values.yaml` defaults, `-f` files, `--set`/`--set-string`/`--set-file` overrides. `values.schema.json` can validate them.
- **Built-in objects:** `.Values`, `.Release` (Name, Namespace, Revision), `.Chart`, `.Capabilities` (cluster version, APIs), `.Files`, `.Template`.
- **Template functions:** Go templates plus the Sprig library: `default`, `quote`, `toYaml`, `nindent`, `include`, `required`, `tpl`, `lookup`, `sha256sum`.
- **`_helpers.tpl`:** named templates (`define` / `include`) for names and labels shared by all manifests.
- **Hooks:** `helm.sh/hook` annotations run Jobs at points like `pre-install` or `pre-upgrade` (e.g. database migrations).
- **Dependencies / subcharts:** listed in `Chart.yaml` and fetched with `helm dependency update`.
- **OCI registries:** charts can be pushed and pulled like images (`helm push`, `oci://...`), for example to Amazon ECR.
- **Alternatives and partners:** Kustomize (template-free overlays), Argo CD and Flux (GitOps controllers that can render Helm charts), Helmfile (many releases declaratively).

## Values precedence

Lowest to highest priority:

1. `values.yaml` in the chart (and parent chart values for subcharts)
2. `-f a.yaml -f b.yaml`: each file in order, so `b.yaml` beats `a.yaml`
3. `--set key=value` (and `--set-string`, `--set-file`), applied last

Maps are merged key by key; lists are **replaced** entirely, not merged. Setting a key to `null` removes a default.

```bash
helm template web ./helm/study-app -f helm/study-app/values-prod.yaml --set image.tag=1.27.4 | grep image:
# image: "nginx:1.27.4"   (--set beats values-prod.yaml, which beats values.yaml)
```

## Trade-offs and pitfalls

- **Whitespace and indentation** are the main source of bugs: `{{-` trims, `nindent` adds a newline and indents. Always look at `helm template` output.
- **Values files are not a secret store.** Release Secrets contain the rendered manifests and values, readable by anyone with Secret access in the namespace. Reference existing Secrets (created by External Secrets Operator) instead.
- **Config changes don't roll pods** unless the pod template changes; add a checksum annotation of the config (this chart does it for `env`).
- **Immutable fields:** changing the Deployment selector labels after install breaks upgrades. Keep selector labels minimal and stable (see `_helpers.tpl`).
- **HPA vs. replicas:** if the HPA owns the replica count, don't render `replicas` in the Deployment, or every upgrade resets it (this chart skips it when autoscaling is on).
- **Failed upgrades** can leave a release in `pending-upgrade` or `failed`. Use `--atomic` (roll back automatically on failure) or `--rollback-on-failure` / `--wait` depending on your Helm version, and `--timeout`.
- **Rollback is not a database rollback.** Hooks that ran migrations aren't undone.
- **Drift:** someone `kubectl edit`s a resource; Helm 3's three-way merge handles some cases, but GitOps controllers make drift visible and correct it.
- **Over-templating:** a chart where every field is a value is just YAML with extra steps. Expose what actually varies.

## Interview questions

**1. Which wins: `values.yaml`, `-f prod.yaml`, or `--set`?**
`--set`, because it's applied last; then `-f` files in the order given, then the chart's `values.yaml`. Maps merge by key while lists are replaced wholesale, which surprises people overriding a list of env vars or tolerations. To see the final result, use `helm get values <release> --all` or render with `helm template`.

**2. How do you review what a chart change will do before applying it?**
Run `helm lint`, then `helm template` (or `helm upgrade --dry-run=server`) and diff the rendered manifests, ideally with the helm-diff plugin against the live release. In a GitOps setup, Argo CD or Flux renders the chart and shows the diff in the pull request or UI before sync. Policy checks (Kyverno, OPA Conftest) can run on the rendered YAML in CI.

**3. How does Helm fit into GitOps on EKS?**
Charts live in a registry (often ECR as OCI artifacts) or in git, and per-environment values live in git. Argo CD or Flux renders the chart with those values and reconciles the cluster continuously, so `helm install` isn't run by hand and drift is corrected. Helm's own release history matters less then; git history is the audit trail and rollback is a git revert.

**4. How would you handle secrets in a Helm-deployed app?**
Not in values files. The chart takes the name of an existing Secret (`existingSecret`), and that Secret is created by External Secrets Operator from AWS Secrets Manager, or by Sealed Secrets/SOPS. If values must hold sensitive data temporarily, use helm-secrets with SOPS and KMS, and remember Helm stores rendered values in the release Secret.

**5. An upgrade failed halfway. What state are you in, and what do you do?**
Some resources may have been updated and others not, and the release is marked failed (or stuck `pending-upgrade` if Helm was interrupted). Check `helm history` and `helm status`, inspect the failing resources with kubectl, then either fix and upgrade again or `helm rollback` to the last good revision. Using `--atomic`/`--wait` and a timeout makes Helm roll back automatically next time.

## Try it

Needs `helm` (v3 or newer) and a kind or minikube cluster.

```bash
cd helm                        # run from chapters/36-helm; the chart is ./study-app

# Static checks and rendering (no cluster needed)
helm lint ./study-app
helm lint ./study-app -f study-app/values-prod.yaml
helm template web ./study-app                                  # defaults: Deployment + Service, no HPA
helm template web ./study-app -f study-app/values-prod.yaml    # prod: adds the HPA, no replicas field
helm template web ./study-app --set autoscaling.enabled=true --show-only templates/hpa.yaml

# Install, upgrade, history, rollback
kubectl create namespace demo
helm install web ./study-app -n demo
helm list -n demo
kubectl -n demo get deploy,svc,pods
helm upgrade web ./study-app -n demo --set replicaCount=4 --set env.LOG_LEVEL=debug --wait
helm history web -n demo                 # revisions 1 and 2
helm get values web -n demo              # only the user-supplied values
helm get values web -n demo --all        # the merged result
helm get manifest web -n demo | head -40

# A broken upgrade: an image tag that doesn't exist
helm upgrade web ./study-app -n demo --set image.tag=does-not-exist --wait --timeout 60s || true
helm history web -n demo                 # revision 3: failed
kubectl -n demo get pods                 # old pods still serving (maxUnavailable: 0)
helm rollback web 2 -n demo --wait
helm history web -n demo                 # revision 4: "Rollback to 2"

# Where Helm keeps release state
kubectl -n demo get secrets -l owner=helm

helm uninstall web -n demo
kubectl delete namespace demo
```

What to look for: the HPA only appears with `values-prod.yaml` or `autoscaling.enabled=true`; changing `env` changes the `checksum/env` annotation and rolls the pods; each upgrade and rollback adds a revision and a release Secret.

## Further reading

- Helm documentation: https://helm.sh/docs/
- Chart template guide: https://helm.sh/docs/chart_template_guide/
- Chart best practices: https://helm.sh/docs/chart_best_practices/
- Values files: https://helm.sh/docs/chart_template_guide/values_files/
