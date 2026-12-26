# Applee on Kubernetes

## What has and has not been run

| | Status on 2026-12-26 |
|---|---|
| The manifests against the official 1.37 schemas (`kubernetes-validate --strict`) | passed |
| Both app images with the same restrictions (read-only files, no privileges), in plain Docker | run |
| **The manifests on a cluster: scheduling, probes, limits, volumes** | **not run** |
| **The GPU training Job and the LLM image** | **not run** |

The images were tried on a stand-in for `node:22-slim` built from the test machine,
because Docker Hub could not be reached.

## Run it on a local cluster

Needs Docker, [kind](https://kind.sigs.k8s.io/) and `kubectl`. From the project folder:

    kind create cluster --name applee
    docker build -t applee-server .
    docker build -f Dockerfile.client -t applee-client .
    kind load docker-image applee-server:latest applee-client:latest --name applee
    kubectl apply -f k8s/app.yaml
    kubectl -n applee rollout status deployment/server --timeout=120s
    kubectl -n applee rollout status deployment/client --timeout=120s
    kubectl -n applee get pods

Then forward both ports, each in its own terminal, and open <http://localhost:5173>:

    kubectl -n applee port-forward service/server 3000:3000
    kubectl -n applee port-forward service/client 5173:5173

Check that feedback survives a restart:

    curl -X POST localhost:3000/v1/feedback -d '{"model":"geography","question":"capital france","answer":"Paris is the capital of France.","rating":"up"}'
    kubectl -n applee rollout restart deployment/server
    kubectl -n applee rollout status deployment/server
    kubectl -n applee exec deployment/server -- ls server/data/feedback

If a pod does not become ready, these say why:

    kubectl -n applee describe pod -l app=applee-server
    kubectl -n applee logs deployment/server

Remove everything with `kind delete cluster --name applee`.

## Train on a GPU

Needs a cluster whose nodes have an NVIDIA GPU and the
[NVIDIA device plugin](https://github.com/NVIDIA/k8s-device-plugin). A plain `kind`
cluster has neither, so the pod would stay `Pending`.

    docker build -f llm/Dockerfile -t applee-llm .
    # make the image available to the cluster: push it to your registry and change
    # `image:` in train-gpu.yaml, or import it on a single-node cluster
    kubectl apply -f k8s/app.yaml
    kubectl apply -f k8s/train-gpu.yaml
    kubectl -n applee logs -f job/train-llm

The adapter is written to the `applee-llm` volume. To copy it out, run a pod that
mounts that volume and use `kubectl cp`. To train again, first run
`kubectl -n applee delete job train-llm`.

## Limits

- One copy of the server: it keeps feedback and the rate limit to itself.
- No Ingress or HTTPS. Use it through port forwarding, or add your own before sharing it.
- Uploading and training from the browser stay off (`PLATFORM` is not set).
- The manifests do not serve the fine-tuned model.
