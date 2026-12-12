# Shared fail-closed validation of a strict Trivy image report.
validate_report() {
  jq -e --arg id "${1}" '
          .SchemaVersion == 2 and .ArtifactType == "container_image" and
          .Metadata.ImageID == $id and
          (.Results | type == "array" and length > 0) and
          all(.Results[];
            type == "object" and
            (.Target | type == "string" and length > 0) and
            (.Class == "os-pkgs" or .Class == "lang-pkgs") and
            (.Type | type == "string" and length > 0) and
            (if has("Vulnerabilities") then
              (.Vulnerabilities | type == "array" and length == 0)
             else true end)
          )
        ' "${2}" >/dev/null
}
