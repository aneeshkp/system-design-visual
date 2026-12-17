# StatefulSets

## In one minute

A Deployment's pods are interchangeable cattle; a StatefulSet's pods are pets with names. Each pod gets a stable ordinal name (`db-0`, `db-1`, `db-2`), its own PersistentVolumeClaim that follows it to whatever node it lands on, and its own DNS name through a headless Service. Pods are created in order and removed in reverse order. That's what databases, Kafka, ZooKeeper and etcd need, but a StatefulSet doesn't replicate data or handle failover by itself: the application or an operator does that.

## How it works

These steps match the animation on the site.

1. The StatefulSet creates `db-0` first, along with PVC `data-db-0` from the `volumeClaimTemplates`, and waits until `db-0` is Running and Ready.
2. Then `db-1`, then `db-2`, each with its own PVC (`data-db-1`, `data-db-2`).
3. The headless Service (`clusterIP: None`) publishes a DNS record per pod: `db-0.db.<ns>.svc.cluster.local`, and so on, so peers and clients can address a specific member (for example, "the primary is db-0").
4. `db-1` dies or is rescheduled to another node. It comes back with the same name, and the same PVC reattaches (with EBS, in the same availability zone), so its data is still there.
5. Scaling down removes the highest ordinal first (`db-2`). With `whenScaled: Retain` its PVC is kept, so scaling back up reattaches the old data.

## Key terms

- **Ordinal identity:** pod names `<statefulset>-<n>`, from 0 (or `.spec.ordinals.start`).
- **volumeClaimTemplates:** create one PVC per pod, named `<template>-<statefulset>-<n>`.
- **Headless Service:** `clusterIP: None`; `serviceName` in the StatefulSet must point to it.
- **podManagementPolicy:** `OrderedReady` (default, one at a time) or `Parallel`.
- **updateStrategy:** `RollingUpdate` (reverse ordinal order, with `partition` for staged/canary updates) or `OnDelete`.
- **persistentVolumeClaimRetentionPolicy:** `whenDeleted` and `whenScaled`, each `Retain` (default) or `Delete`.
- **StorageClass / volumeBindingMode:** `WaitForFirstConsumer` creates the volume in the zone where the pod is scheduled; essential for zonal disks like EBS.
- **ReadWriteOnce:** the volume attaches to one node at a time.
- **Operator:** a controller with domain knowledge (CloudNativePG, Strimzi for Kafka, the Redis or MySQL operators) that handles replication, failover, backups and upgrades on top of StatefulSets.

## Trade-offs and pitfalls

- **Not HA on its own.** If `db-0` is your primary and its node dies, the StatefulSet just waits to reschedule it. Failover, replication and split-brain protection come from the app or an operator.
- **Zonal volumes pin pods to a zone.** An EBS volume can't move across AZs, so if that AZ has no capacity the pod stays Pending. Spread members across zones and replicate at the app layer.
- **Stuck on a dead node:** the controller won't create a replacement `db-1` until the old one is confirmed gone (to avoid two pods with the same identity writing to the same disk). A node that's unreachable rather than deleted can leave the pod `Terminating` until the node object is removed or a non-graceful shutdown taint is applied.
- **OrderedReady can wedge:** if `db-1` never becomes ready, `db-2` is never created and rolling updates halt. Fix the pod, and sometimes delete it manually after reverting the template.
- **Volume resizing** through `volumeClaimTemplates` isn't supported in place; you expand each PVC individually (if the StorageClass allows expansion).
- **Deleting the StatefulSet keeps PVCs by default,** which is safe but leaves orphaned disks and costs. Decide on retention deliberately.
- **On AWS, a managed database** (RDS, Aurora, ElastiCache, MSK) is often the better answer than running stateful systems on Kubernetes, unless you need portability or features the managed service lacks.

## Interview questions

**1. When would you use a StatefulSet instead of a Deployment?**
When pods need a stable identity, stable per-pod storage, or ordered startup and shutdown: databases, consensus systems (etcd, ZooKeeper), Kafka brokers, or any cluster where members address each other by name. If pods are interchangeable and state lives elsewhere, a Deployment is simpler and rolls out faster.

**2. `db-1` is rescheduled to another node. What happens to its data?**
The pod is recreated with the same name, and its PVC `data-db-1` still points to the same PersistentVolume, which detaches from the old node and attaches to the new one. On EKS with EBS, the new node must be in the same AZ, which the scheduler handles via the volume's node affinity. If no node in that AZ has room, the pod stays Pending until Karpenter adds one there.

**3. Is a 3-replica StatefulSet of Postgres highly available?**
No: it's three independent Postgres instances with their own disks. You need replication configured between them, a mechanism to elect and promote a new primary, fencing to prevent split-brain, and a Service that tracks the current primary. Operators like CloudNativePG or Patroni-based ones provide that; on AWS, RDS or Aurora Multi-AZ gives it as a managed service.

**4. How would you safely roll out a new version to a database StatefulSet?**
Use `RollingUpdate` with a `partition`: setting partition to 2 updates only `db-2`, so you can verify it as a canary before lowering the partition to update the rest. Pods update in reverse ordinal order, waiting for each to be ready. A PodDisruptionBudget limits voluntary disruptions during node drains, and the operator (if any) should handle switching over the primary before it's restarted.

**5. What does the headless Service give you that a normal Service doesn't?**
A normal Service has one virtual IP that load-balances across pods, which is wrong when a client needs a specific member. A headless Service has no VIP; DNS returns all pod IPs for the service name and a stable A record per pod (`db-0.db.ns.svc.cluster.local`). With `publishNotReadyAddresses`, members can discover each other even before they're ready, which bootstrapping clusters often need.

## Try it

Needs a default StorageClass (kind and minikube both ship one).

```bash
kubectl apply -f headless-service.yaml -f statefulset.yaml

# Ordered startup: db-0 must be Ready before db-1 is created, and so on
kubectl get pods -l app=db --watch        # Ctrl+C once db-2 is Running
kubectl get pvc                           # data-db-0, data-db-1, data-db-2

# Stable DNS names, one per pod
kubectl run dns --rm -it --image=busybox:1.36 --restart=Never -- \
  sh -c 'nslookup db; nslookup db-0.db; nslookup db-2.db'

# Write data to db-1, kill the pod, and read it back
kubectl exec db-1 -- redis-cli set greeting "hello from db-1"
kubectl get pod db-1 -o jsonpath='{.spec.nodeName}{"\n"}'
kubectl delete pod db-1
kubectl get pods -l app=db --watch        # db-1 comes back with the same name
kubectl exec db-1 -- redis-cli get greeting      # "hello from db-1": same PVC reattached
kubectl get pvc data-db-1                         # same claim, same volume name as before

# Scale down and up: the highest ordinal goes first, its PVC is retained
kubectl exec db-2 -- redis-cli set marker kept
kubectl scale statefulset db --replicas=2         # db-2 removed
kubectl get pvc data-db-2                         # still Bound (whenScaled: Retain)
kubectl scale statefulset db --replicas=3
kubectl exec db-2 -- redis-cli get marker         # "kept"

# Staged update with a partition: only ordinals >= 2 get the new template
kubectl patch statefulset db -p '{"spec":{"updateStrategy":{"rollingUpdate":{"partition":2}}}}'
kubectl set image statefulset/db redis=redis:7.4-alpine
kubectl get pods -l app=db -o custom-columns=NAME:.metadata.name,IMAGE:.spec.containers[0].image
kubectl patch statefulset db -p '{"spec":{"updateStrategy":{"rollingUpdate":{"partition":0}}}}'
```

Clean up (PVCs are retained on delete, so remove them explicitly):

```bash
kubectl delete -f statefulset.yaml -f headless-service.yaml
kubectl delete pvc data-db-0 data-db-1 data-db-2
```

## Further reading

- StatefulSets: https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/
- StatefulSet basics tutorial: https://kubernetes.io/docs/tutorials/stateful-application/basic-stateful-set/
- Persistent volumes: https://kubernetes.io/docs/concepts/storage/persistent-volumes/
- DNS for Services and Pods: https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/
